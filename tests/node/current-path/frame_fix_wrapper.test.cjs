const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');

function loadFrameFixHelpers(overrides) {
  const wrapperPath = path.join(__dirname, '..', '..', '..', 'stubs', 'frame-fix', 'frame-fix-wrapper.js');
  const source = fs.readFileSync(wrapperPath, 'utf8');
  const helperStart = source.indexOf('function wrapAliasedFileSystemHandler');
  const ipcTapEnd = source.indexOf('// ============================================================\n// IPC TAP');
  const criticalEnd = source.indexOf('// ============================================================\n// CRITICAL: Patch ipcMain IMMEDIATELY before any asar code runs');
  const helperEnd = ipcTapEnd !== -1 ? ipcTapEnd : criticalEnd;
  if (helperStart === -1 || helperEnd === -1 || helperEnd <= helperStart) {
    throw new Error('Failed to locate frame-fix helper block in ' + wrapperPath);
  }

  const helperSource = source.slice(helperStart, helperEnd);
  const context = {
    REAL_PLATFORM: 'linux',
    console: {
      log: () => {},
      error: () => {},
    },
    global: {},
    DEFAULT_FILESYSTEM_PATH_ALIASES: overrides && overrides.DEFAULT_FILESYSTEM_PATH_ALIASES
      ? overrides.DEFAULT_FILESYSTEM_PATH_ALIASES
      : [],
    isFileSystemPathRewriteChannel: overrides && overrides.isFileSystemPathRewriteChannel
      ? overrides.isFileSystemPathRewriteChannel
      : (() => false),
    rewriteAliasedFilePath: overrides && overrides.rewriteAliasedFilePath
      ? overrides.rewriteAliasedFilePath
      : ((value) => value),
    // IN-03: the wrapper now imports these IPC-arg helpers from asar_adapter.js
    // instead of re-declaring them inline. Inject the same default behavior the
    // adapter provides so the extracted helper block resolves them in the VM.
    isElectronIpcEvent: overrides && overrides.isElectronIpcEvent
      ? overrides.isElectronIpcEvent
      : ((value) => !!(value && typeof value === 'object' &&
        (value.sender || value.senderFrame || value.frameId || value.processId))),
    splitIpcArgs: overrides && overrides.splitIpcArgs
      ? overrides.splitIpcArgs
      : ((args) => {
        if (!Array.isArray(args) || args.length === 0) {
          return { eventArg: null, payloadArgs: [] };
        }
        const looksLikeEvent = !!(args[0] && typeof args[0] === 'object' &&
          (args[0].sender || args[0].senderFrame || args[0].frameId || args[0].processId));
        return looksLikeEvent
          ? { eventArg: args[0], payloadArgs: args.slice(1) }
          : { eventArg: null, payloadArgs: args.slice() };
      }),
    joinIpcArgs: overrides && overrides.joinIpcArgs
      ? overrides.joinIpcArgs
      : ((eventArg, payloadArgs) => (eventArg ? [eventArg, ...(payloadArgs || [])] : (payloadArgs || []))),
    require: overrides && typeof overrides.require === 'function'
      ? overrides.require
      : (() => {
        throw new Error('Unexpected require');
      }),
  };

  vm.createContext(context);
  vm.runInContext(helperSource, context, { filename: path.basename(wrapperPath) });
  return context;
}

// CR-01 / PLAT-01: extract ONLY the top-of-file IIFE block that rewrites
// process.resourcesPath, and run it in a vm with a fake `process` whose
// `platform` we control. The block is the leading `if (process.platform ===
// 'linux') { ... }`, stably bounded by the resourcesPath-rewrite gate at the
// start and the systemPreferences patch comment that follows it.
function runTopResourcesPathBlock(platform, options) {
  options = options || {};
  const wrapperPath = path.join(__dirname, '..', '..', '..', 'stubs', 'frame-fix', 'frame-fix-wrapper.js');
  const source = fs.readFileSync(wrapperPath, 'utf8');
  const blockStart = source.indexOf("if (process.platform === 'linux') {");
  const blockEnd = source.indexOf('// Patch macOS-only systemPreferences methods');
  if (blockStart === -1 || blockEnd === -1 || blockEnd <= blockStart) {
    throw new Error('Failed to locate top resourcesPath IIFE block in ' + wrapperPath);
  }
  const blockSource = source.slice(blockStart, blockEnd);

  const fakeProcess = {
    platform,
    resourcesPath: options.resourcesPath || '/Applications/Claude.app/Contents/Resources',
    env: options.env || {},
  };

  const fakeFs = {
    statSyncCalls: [],
    statSync(p) {
      this.statSyncCalls.push(p);
      if (options.systemDisclaimerUid !== undefined) {
        return { uid: options.systemDisclaimerUid };
      }
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    },
  };

  const fakePath = require('path').posix;
  const fakeOs = {
    homedir: () => options.homedir || '/home/tester',
  };

  let definePropertyCalls = 0;
  const realDefineProperty = Object.defineProperty;
  Object.defineProperty = function(target, prop, descriptor) {
    if (target === fakeProcess && prop === 'resourcesPath') {
      definePropertyCalls += 1;
    }
    return realDefineProperty.call(Object, target, prop, descriptor);
  };

  const context = {
    process: fakeProcess,
    Object,
    require(request) {
      if (request === 'fs') return fakeFs;
      if (request === 'path') return fakePath;
      if (request === 'os') return fakeOs;
      throw new Error('Unexpected require: ' + request);
    },
  };

  try {
    vm.createContext(context);
    vm.runInContext(blockSource, context, { filename: 'frame-fix-wrapper.js (top IIFE)' });
  } finally {
    Object.defineProperty = realDefineProperty;
  }

  return {
    resourcesPath: fakeProcess.resourcesPath,
    definePropertyCalls,
    statSyncCalls: fakeFs.statSyncCalls,
  };
}

test('top IIFE does NOT rewrite process.resourcesPath on darwin (CR-01 regression guard)', () => {
  const nativeResourcesPath = '/Applications/Claude.app/Contents/Resources';
  const result = runTopResourcesPathBlock('darwin', {
    resourcesPath: nativeResourcesPath,
  });
  // The whole rewrite block is gated behind `process.platform === 'linux'`. On
  // darwin it must be a no-op: the native signed-bundle resourcesPath is kept,
  // and Object.defineProperty is never invoked on process.resourcesPath.
  assert.equal(result.resourcesPath, nativeResourcesPath);
  assert.equal(result.definePropertyCalls, 0);
  assert.deepEqual(result.statSyncCalls, []);
});

test('top IIFE DOES rewrite process.resourcesPath to XDG cowork-resources on linux (proves the guard is meaningful)', () => {
  const result = runTopResourcesPathBlock('linux', {
    resourcesPath: '/usr/lib/electron/resources',
    homedir: '/home/tester',
    env: {},
  });
  // No system disclaimer (statSync throws ENOENT), so the rewrite fires and
  // points resourcesPath at the XDG cowork-resources dir. This proves the test
  // harness actually exercises the rewrite path the darwin case must skip.
  assert.equal(result.resourcesPath, '/home/tester/.config/Claude/cowork-resources');
  assert.equal(result.definePropertyCalls, 1);
});

test('top IIFE honors XDG_CONFIG_HOME when rewriting resourcesPath on linux', () => {
  const result = runTopResourcesPathBlock('linux', {
    resourcesPath: '/usr/lib/electron/resources',
    env: { XDG_CONFIG_HOME: '/custom/xdg' },
  });
  assert.equal(result.resourcesPath, '/custom/xdg/Claude/cowork-resources');
  assert.equal(result.definePropertyCalls, 1);
});

test('top IIFE skips the rewrite on linux when a root-owned system disclaimer is present', () => {
  const nativeResourcesPath = '/opt/claude/resources';
  const result = runTopResourcesPathBlock('linux', {
    resourcesPath: nativeResourcesPath,
    systemDisclaimerUid: 0,
  });
  // A root-owned (uid===0) system disclaimer means the packaged resources are
  // already in place; the XDG rewrite must NOT clobber them.
  assert.equal(result.resourcesPath, nativeResourcesPath);
  assert.equal(result.definePropertyCalls, 0);
});

test('shouldRunLinuxCompensations gates the four Linux-only blocks on captured platform (PLAT-01)', () => {
  const helpers = loadFrameFixHelpers();
  // Linux: all four compensation blocks (global-shortcut default, TMPDIR/VM
  // bundle/disclaimer setup, window-all-closed quit) run.
  assert.equal(helpers.shouldRunLinuxCompensations('linux'), true);
  // darwin: every compensation is skipped — the genuine macOS env is correct.
  assert.equal(helpers.shouldRunLinuxCompensations('darwin'), false);
  // Any other platform is treated as non-Linux (skip) rather than crashing.
  assert.equal(helpers.shouldRunLinuxCompensations('win32'), false);
});

test('disclaimer binary write target is never produced on darwin (PLAT-01, Pitfall 5)', () => {
  const helpers = loadFrameFixHelpers();
  const pathModule = require('path');
  // The disclaimer write lands inside the signed app bundle. Confirm the gate
  // that controls it is FALSE on darwin, so the write at
  // path.dirname(resourcesPath)/Helpers/disclaimer never executes on macOS.
  const resourcesPath = '/Applications/Claude.app/Contents/Resources';
  const disclaimerBin = helpers.computeDisclaimerBinPath(resourcesPath, pathModule);
  assert.equal(disclaimerBin, '/Applications/Claude.app/Contents/Helpers/disclaimer');
  // The block is guarded by shouldRunLinuxCompensations(REAL_PLATFORM); on darwin
  // that is false, so the bundle-corrupting write is skipped.
  assert.equal(helpers.shouldRunLinuxCompensations('darwin'), false);
});

test('window-all-closed quit handler is skipped on darwin (PLAT-01, Pitfall 13)', () => {
  const helpers = loadFrameFixHelpers();
  // The window-all-closed -> gracefulQuit registration is wrapped in
  // shouldRunLinuxCompensations(REAL_PLATFORM). On darwin it must not register,
  // leaving the macOS Dock convention (stay alive with no windows) to the asar.
  assert.equal(helpers.shouldRunLinuxCompensations('darwin'), false);
  // And it DOES register on Linux.
  assert.equal(helpers.shouldRunLinuxCompensations('linux'), true);
});

test('installLinuxMenuInterceptors tolerates missing app.setApplicationMenu and hides menus instead of throwing', () => {
  const app = new EventEmitter();
  const fakeWindow = {
    hiddenStates: [],
    setMenuBarVisibility(value) {
      this.hiddenStates.push(value);
    },
  };
  const electronModule = {
    app,
    BrowserWindow: {
      getAllWindows() {
        return [fakeWindow];
      },
    },
    Menu: {
      calls: [],
      setApplicationMenu(menu) {
        this.calls.push(menu);
      },
      setDefaultApplicationMenu() {
        if (typeof app.setApplicationMenu !== 'function') {
          throw new TypeError('app.setApplicationMenu is not a function');
        }
        return app.setApplicationMenu(null);
      },
    },
  };

  const helpers = loadFrameFixHelpers({
    require(request) {
      if (request === 'electron') {
        return electronModule;
      }
      throw new Error('Unexpected require: ' + request);
    },
  });

  helpers.installLinuxMenuInterceptors(electronModule);

  assert.equal(typeof app.setApplicationMenu, 'function');
  assert.doesNotThrow(() => {
    electronModule.Menu.setDefaultApplicationMenu();
  });
  assert.deepEqual(electronModule.Menu.calls, []);
  assert.deepEqual(fakeWindow.hiddenStates, [false]);
});

test('installLinuxMenuInterceptors accepts function-valued electron.Menu with static methods', () => {
  const app = new EventEmitter();
  const fakeWindow = {
    hiddenStates: [],
    setMenuBarVisibility(value) {
      this.hiddenStates.push(value);
    },
  };
  function Menu() {}
  Menu.calls = [];
  Menu.setApplicationMenu = function(menu) {
    Menu.calls.push(menu);
  };
  Menu.setDefaultApplicationMenu = function() {
    if (typeof app.setApplicationMenu !== 'function') {
      throw new TypeError('app.setApplicationMenu is not a function');
    }
    return app.setApplicationMenu(null);
  };

  const electronModule = {
    app,
    BrowserWindow: {
      getAllWindows() {
        return [fakeWindow];
      },
    },
    Menu,
  };

  const helpers = loadFrameFixHelpers();
  helpers.installLinuxMenuInterceptors(electronModule);

  assert.equal(typeof app.setApplicationMenu, 'function');
  assert.doesNotThrow(() => {
    electronModule.Menu.setDefaultApplicationMenu();
  });
  assert.deepEqual(Menu.calls, []);
  assert.deepEqual(fakeWindow.hiddenStates, [false]);
});

test('installLinuxMenuInterceptors retries after an early electron shape without Menu', () => {
  const helpers = loadFrameFixHelpers();
  const earlyElectronModule = { app: new EventEmitter() };
  helpers.installLinuxMenuInterceptors(earlyElectronModule);

  assert.equal(helpers.global.__coworkLinuxMenuInterceptorsInstalled, undefined);

  const app = new EventEmitter();
  const fakeWindow = {
    hiddenStates: [],
    setMenuBarVisibility(value) {
      this.hiddenStates.push(value);
    },
  };
  const lateElectronModule = {
    app,
    BrowserWindow: {
      getAllWindows() {
        return [fakeWindow];
      },
    },
    Menu: {
      calls: [],
      setApplicationMenu(menu) {
        this.calls.push(menu);
      },
      setDefaultApplicationMenu() {
        return this.setApplicationMenu(null);
      },
    },
  };

  helpers.installLinuxMenuInterceptors(lateElectronModule);

  assert.equal(helpers.global.__coworkLinuxMenuInterceptorsInstalled, true);
  assert.doesNotThrow(() => {
    lateElectronModule.Menu.setDefaultApplicationMenu();
  });
  assert.deepEqual(lateElectronModule.Menu.calls, []);
  assert.deepEqual(fakeWindow.hiddenStates, [false]);
});

test('describeLinuxMenuApiShape reports uncovered menu API surface', () => {
  const helpers = loadFrameFixHelpers();
  const app = new EventEmitter();
  const electronModule = {
    app,
    Menu: {
      setApplicationMenu() {},
    },
  };

  const shape = helpers.describeLinuxMenuApiShape(electronModule);

  assert.equal(shape.hasMenuObject, true);
  assert.equal(shape.hasMenuSetApplicationMenu, true);
  assert.equal(shape.hasMenuSetDefaultApplicationMenu, false);
  assert.equal(shape.hasAppObject, true);
  assert.equal(shape.hasAppSetApplicationMenu, false);
  assert.deepEqual(Array.from(shape.missing), [
    'Menu.setDefaultApplicationMenu',
    'app.setApplicationMenu',
  ]);
});

test('describeLinuxMenuApiShape treats function-valued Menu as present', () => {
  const helpers = loadFrameFixHelpers();
  function Menu() {}
  Menu.setApplicationMenu = function() {};

  const shape = helpers.describeLinuxMenuApiShape({
    app: new EventEmitter(),
    Menu,
  });

  assert.equal(shape.hasMenuObject, true);
  assert.equal(shape.hasMenuSetApplicationMenu, true);
  assert.equal(shape.hasMenuSetDefaultApplicationMenu, false);
  assert.deepEqual(Array.from(shape.missing), [
    'Menu.setDefaultApplicationMenu',
    'app.setApplicationMenu',
  ]);
});

test('installLinuxMenuInterceptors stores menu in global.__coworkApplicationMenu', () => {
  const app = new EventEmitter();
  const fakeWindow = {
    setMenuBarVisibility() {},
  };
  const electronModule = {
    app,
    BrowserWindow: {
      getAllWindows() { return [fakeWindow]; },
    },
    Menu: {
      setApplicationMenu() {},
    },
  };

  const helpers = loadFrameFixHelpers();
  helpers.installLinuxMenuInterceptors(electronModule);

  const fakeMenu = { label: 'File', popup() {} };
  electronModule.Menu.setApplicationMenu(fakeMenu);
  assert.equal(helpers.global.__coworkApplicationMenu, fakeMenu);
});

test('LIVE_EVENT_IGNORED_TYPES includes progress and last-prompt alongside queue-operation', () => {
  // Validate the canonical set in session_normalization.js (single source of truth).
  const { LIVE_EVENT_IGNORED_TYPES } = require('../../../stubs/cowork/session_normalization.js');
  const expectedTypes = ['queue-operation', 'progress', 'last-prompt', 'rate_limit_event'];
  for (const type of expectedTypes) {
    assert.ok(LIVE_EVENT_IGNORED_TYPES.has(type), `missing type: ${type}`);
  }
  assert.strictEqual(LIVE_EVENT_IGNORED_TYPES.size, expectedTypes.length, 'unexpected extra types in set');
});

test('isIgnoredLiveEventType only filters onEvent channels', () => {
  // Validate the channel guard in the consolidated isIgnoredLiveEventType.
  const { isIgnoredLiveEventType } = require('../../../stubs/cowork/session_normalization.js');
  // Should filter onEvent channels with a matching payload type
  assert.strictEqual(
    isIgnoredLiveEventType('$eipc_message$_uuid_$_ns_$_LocalAgentModeSessions_$_onEvent', { type: 'progress' }),
    'progress',
  );
  assert.strictEqual(
    isIgnoredLiveEventType('$eipc_message$_uuid_$_ns_$_LocalSessions_$_onEvent', { type: 'rate_limit_event' }),
    'rate_limit_event',
  );
  // Should NOT filter non-onEvent channels
  assert.strictEqual(
    isIgnoredLiveEventType('$eipc_message$_uuid_$_ns_$_LocalAgentModeSessions_$_getSession', { type: 'progress' }),
    null,
  );
  // Should NOT filter non-ignored types
  assert.strictEqual(
    isIgnoredLiveEventType('$eipc_message$_uuid_$_ns_$_LocalAgentModeSessions_$_onEvent', { type: 'assistant' }),
    null,
  );
});

test('registerElectronAppListener degrades safely when electron app is unavailable', () => {
  const helpers = loadFrameFixHelpers({
    require(request) {
      if (request === 'electron') {
        return {};
      }
      throw new Error('Unexpected require: ' + request);
    },
  });

  const result = helpers.registerElectronAppListener(null, 'window-all-closed', () => {}, 'window-all-closed');
  assert.equal(result, false);
});

test('wrapAliasedFileSystemHandler rewrites stale historical file paths on the early invokeHandlers path', async () => {
  const seenPaths = [];
  const helpers = loadFrameFixHelpers({
    DEFAULT_FILESYSTEM_PATH_ALIASES: [
      {
        from: '/home/zack/dev/claude-cowork-linux/backend',
        to: '/home/zack/dev/claude-linux/backend',
      },
    ],
    isFileSystemPathRewriteChannel(channel) {
      return channel.endsWith('filesystem_$_readlocalfile');
    },
    rewriteAliasedFilePath(inputPath) {
      if (inputPath === '/home/zack/dev/claude-cowork-linux/backend/src/types.ts') {
        return '/home/zack/dev/claude-linux/backend/src/types.ts';
      }
      return inputPath;
    },
  });

  const wrapped = helpers.wrapAliasedFileSystemHandler(
    '$eipc_message$_x_$_claude.web_$_filesystem_$_readlocalfile',
    async (targetPath) => {
      seenPaths.push(targetPath);
      return { ok: true };
    },
  );

  const result = await wrapped('/home/zack/dev/claude-cowork-linux/backend/src/types.ts');
  assert.deepEqual(seenPaths, ['/home/zack/dev/claude-linux/backend/src/types.ts']);
  assert.deepEqual(result, { ok: true });
});

test('wrapAliasedFileSystemHandler defers to the asar adapter once it is available', async () => {
  const seenPaths = [];
  const helpers = loadFrameFixHelpers({
    isFileSystemPathRewriteChannel(channel) {
      return channel.endsWith('filesystem_$_readlocalfile');
    },
  });

  const wrapped = helpers.wrapAliasedFileSystemHandler(
    '$eipc_message$_x_$_claude.web_$_filesystem_$_readlocalfile',
    async (targetPath) => {
      seenPaths.push(targetPath);
      return { ok: true };
    },
    () => ({
      wrapHandler(channel, handler) {
        return async (...args) => handler('/registry/recovered.txt', ...args.slice(1));
      },
    }),
  );

  const result = await wrapped('/historical/file.txt');
  assert.deepEqual(seenPaths, ['/registry/recovered.txt']);
  assert.deepEqual(result, { ok: true });
});

test('wrapAliasedFileSystemHandler fallback rewrites real extracted-app readLocalFile(sessionId, path) shapes', async () => {
  const seenCalls = [];
  const helpers = loadFrameFixHelpers({
    DEFAULT_FILESYSTEM_PATH_ALIASES: [
      {
        from: '/historical/root',
        to: '/resolved/root',
      },
    ],
    isFileSystemPathRewriteChannel(channel) {
      return channel.endsWith('filesystem_$_readlocalfile');
    },
    rewriteAliasedFilePath(inputPath) {
      if (inputPath === '/historical/root/file.txt') {
        return '/resolved/root/file.txt';
      }
      return inputPath;
    },
  });

  const wrapped = helpers.wrapAliasedFileSystemHandler(
    '$eipc_message$_x_$_claude.web_$_filesystem_$_readlocalfile',
    async (event, sessionId, targetPath) => {
      seenCalls.push({ event, sessionId, targetPath });
      return { ok: true };
    },
  );

  const event = { sender: { id: 55 } };
  const result = await wrapped(event, 'local_demo', '/historical/root/file.txt');
  assert.deepEqual(seenCalls, [{
    event,
    sessionId: 'local_demo',
    targetPath: '/resolved/root/file.txt',
  }]);
  assert.deepEqual(result, { ok: true });
});

test('wrapAliasedFileSystemHandler preserves structured relink-required errors from the delegated adapter boundary', async () => {
  const helpers = loadFrameFixHelpers({
    isFileSystemPathRewriteChannel(channel) {
      return channel.endsWith('filesystem_$_readlocalfile');
    },
  });

  const wrapped = helpers.wrapAliasedFileSystemHandler(
    '$eipc_message$_x_$_claude.web_$_filesystem_$_readlocalfile',
    async () => ({ ok: true }),
    () => ({
      wrapHandler() {
        return async () => {
          const error = new Error('Missing tracked FileSystem path requires relink: /workspace/missing.txt');
          error.code = 'COWORK_FILE_RELINK_REQUIRED';
          error.fileId = 'file_missing';
          error.fileResolution = 'missing';
          error.localSessionId = 'local_demo';
          error.requestedPath = '/workspace/missing.txt';
          error.resolvedPath = '/workspace/missing.txt';
          error.relinkRequired = true;
          error.candidates = [];
          error.ambiguity = null;
          throw error;
        };
      },
    }),
  );

  await assert.rejects(
    async () => {
      await wrapped({ sender: { id: 56 } }, 'local_demo', '/workspace/missing.txt');
    },
    (error) => {
      assert.equal(error.code, 'COWORK_FILE_RELINK_REQUIRED');
      assert.equal(error.fileId, 'file_missing');
      assert.equal(error.fileResolution, 'missing');
      assert.equal(error.localSessionId, 'local_demo');
      assert.equal(error.requestedPath, '/workspace/missing.txt');
      assert.equal(error.resolvedPath, '/workspace/missing.txt');
      assert.equal(error.relinkRequired, true);
      return true;
    }
  );
});
