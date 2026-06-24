/**
 * TDD tests for AuthRequest.start() platform branch in claude-native/index.js.
 *
 * Strategy: extract the AuthRequest.start() body and run it in a controlled
 * subprocess, injecting:
 *   - global.__coworkRealPlatform ('darwin' or 'linux')
 *   - mock execFile that captures which opener command is called
 *   - the ALLOWED_AUTH_ORIGINS allowlist (unchanged from stub)
 *
 * Wave 0 RED requirement: darwin branch tests fail because AuthRequest.start()
 * always calls 'xdg-open' unconditionally before task 2 adds the platform branch.
 * After task 2 (GREEN): all tests pass.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO_ROOT = path.join(__dirname, '..', '..', '..');

/**
 * Run the AuthRequest.start() logic in a subprocess, injecting a mock execFile
 * to capture the opener command used.
 *
 * @param {string} realPlatform - 'darwin' or 'linux'
 * @param {string} url - URL to pass to start()
 * @returns {{ openerCommand: string|null, execFileCalled: boolean, error: string|null }}
 */
function runAuthStartProbe(realPlatform, url) {
  const stubSource = fs.readFileSync(
    path.join(REPO_ROOT, 'stubs', '@ant', 'claude-native', 'index.js'),
    'utf8'
  );

  // Extract the AuthRequest class body. We locate the class declaration.
  const classStart = stubSource.indexOf('\nclass AuthRequest extends EventEmitter {');
  if (classStart === -1) throw new Error('AuthRequest class not found in source');

  // Find the end of the class by matching braces
  let depth = 0;
  let classEnd = -1;
  for (let i = classStart; i < stubSource.length; i++) {
    if (stubSource[i] === '{') depth++;
    else if (stubSource[i] === '}') {
      depth--;
      if (depth === 0) {
        classEnd = i + 1;
        break;
      }
    }
  }
  if (classEnd === -1) throw new Error('Could not find end of AuthRequest class');

  const classSource = stubSource.slice(classStart, classEnd);

  // Build a script that extracts the result
  const script = `
    'use strict';
    const EventEmitter = require('events');

    // Set platform global (simulating frame-fix-wrapper.js)
    global.__coworkRealPlatform = ${JSON.stringify(realPlatform)};

    // REAL_PLATFORM — task 2 adds this at module scope in claude-native/index.js
    const REAL_PLATFORM = global.__coworkRealPlatform || process.platform;

    // Mock child_process.execFile to capture the opener command
    let execFileCalled = false;
    let capturedCommand = null;
    let capturedArgs = null;

    const mockExecFile = function(command, args, callback) {
      execFileCalled = true;
      capturedCommand = command;
      capturedArgs = Array.isArray(args) ? args.slice() : null;
      if (typeof callback === 'function') callback(null);
    };

    // Inject require so 'child_process' returns our mock
    const origRequire = require;
    const childProcessMock = {
      execFile: mockExecFile,
    };

    // Patch require in the class scope via a global
    global.__mockChildProcess = childProcessMock;

    ${classSource}

    // Override the require inside the class: the class body calls
    // require('child_process') inside start(). We need to intercept that.
    // Since we've already evaluated the class source with a local variable
    // 'mockExecFile', we patch the class prototype to use it directly.
    // But the original source calls require('child_process') — we need to
    // intercept at the module level.
    //
    // The simplest approach: monkey-patch Module._resolveFilename or
    // just re-patch the require in the script scope:
    const Module = require('module');
    const origLoad = Module._load;
    Module._load = function(request, parent, isMain) {
      if (request === 'child_process') {
        return childProcessMock;
      }
      return origLoad.apply(this, arguments);
    };

    const req = new AuthRequest();
    // Listen for error events to prevent unhandled error crashes
    req.on('error', () => {});
    req.start(${JSON.stringify(url)}, null);

    // Give start() a tick to run
    setImmediate(() => {
      const result = {
        execFileCalled,
        capturedCommand,
        capturedArgs,
      };
      console.log(JSON.stringify(result));
      process.exit(0);
    });
  `;

  const result = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    timeout: 5000,
  });

  if (result.status !== 0) {
    throw new Error(
      'Subprocess failed (status ' + result.status + '):\n' +
      result.stderr + '\n' + result.stdout
    );
  }

  try {
    return JSON.parse(result.stdout.trim());
  } catch (e) {
    throw new Error('Failed to parse subprocess output: ' + result.stdout + '\n' + result.stderr);
  }
}

const ALLOWED_URL = 'https://claude.ai/oauth/callback?code=test';
const DISALLOWED_URL = 'https://evil.example.com/phish';

// ─── TESTS ────────────────────────────────────────────────────────────────────

test('AuthRequest.start(): darwin platform uses "open" command', () => {
  const result = runAuthStartProbe('darwin', ALLOWED_URL);
  assert.equal(result.execFileCalled, true, 'execFile should be called on darwin');
  assert.equal(result.capturedCommand, 'open', 'darwin should use "open" not "xdg-open"');
});

test('AuthRequest.start(): linux platform uses "xdg-open" command', () => {
  const result = runAuthStartProbe('linux', ALLOWED_URL);
  assert.equal(result.execFileCalled, true, 'execFile should be called on linux');
  assert.equal(result.capturedCommand, 'xdg-open', 'linux should use "xdg-open"');
});

test('AuthRequest.start(): blocked URL does not call execFile (allowlist enforced)', () => {
  const result = runAuthStartProbe('linux', DISALLOWED_URL);
  assert.equal(result.execFileCalled, false, 'execFile must not be called for non-Anthropic URL');
});

test('AuthRequest.start(): URL is passed as argument array second arg (not shell string)', () => {
  const result = runAuthStartProbe('linux', ALLOWED_URL);
  assert.equal(result.execFileCalled, true, 'execFile should be called');
  assert.ok(Array.isArray(result.capturedArgs), 'second argument should be an array');
  assert.equal(result.capturedArgs.length, 1, 'argument array should have exactly one element (the URL)');
  assert.equal(result.capturedArgs[0], ALLOWED_URL, 'the URL should be the only element');
});
