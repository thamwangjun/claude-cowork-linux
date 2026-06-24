/**
 * TDD tests for resolveClaudeBinaryPath() — darwin and linux branches.
 *
 * Strategy: subprocess+copy pattern (from claude_swift_mount_path.test.cjs).
 * Each test spawns a child process with the stub loaded in a temp dir,
 * sets global.__coworkRealPlatform to 'darwin' or 'linux', and probes
 * candidate paths via real fs.existsSync (we create/skip actual temp files).
 *
 * Wave 0 RED requirement: tests must FAIL before task 2 adds the macOS branch.
 * After task 2 (GREEN): all tests pass.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO_ROOT = path.join(__dirname, '..', '..', '..');

/**
 * Copy the stub and its cowork dependency into a temp dir, then run a
 * probe script that sets up candidate files and calls resolveClaudeBinaryPath().
 *
 * @param {object} t - test context for cleanup
 * @param {string} realPlatform - 'darwin' or 'linux'
 * @param {object} options
 * @param {string[]} options.existingCandidates - paths (relative to tempHome) to create
 * @param {string} [options.claudeCodePath] - value for CLAUDE_CODE_PATH env var
 * @param {boolean} [options.claudeCodePathExists] - whether to actually create the file at CLAUDE_CODE_PATH
 * @returns {{ status: number, stdout: string, stderr: string }}
 */
function runBinaryResolveProbe(t, realPlatform, options = {}) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-binresolve-'));
  t.after(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  const tempHome = path.join(tempRoot, 'home');
  fs.mkdirSync(tempHome, { recursive: true });

  // Mirror the cowork dependency and the swift stub into tempRoot
  const tempCoworkRoot = path.join(tempRoot, 'cowork');
  const tempStubDir = path.join(tempRoot, 'stubs', '@ant', 'claude-swift', 'js');
  fs.cpSync(path.join(REPO_ROOT, 'stubs', 'cowork'), tempCoworkRoot, { recursive: true });
  fs.mkdirSync(tempStubDir, { recursive: true });
  fs.copyFileSync(
    path.join(REPO_ROOT, 'stubs', '@ant', 'claude-swift', 'js', 'index.js'),
    path.join(tempStubDir, 'index.js')
  );

  // Create candidate files that should "exist"
  const { existingCandidates = [] } = options;
  for (const rel of existingCandidates) {
    // rel is either an absolute path (like /opt/homebrew/bin/claude) that we
    // remap under tempRoot, or a home-relative path.
    const absPath = rel.startsWith('/')
      ? path.join(tempRoot, rel)
      : path.join(tempHome, rel);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, '#!/bin/sh\necho fake-claude\n', { mode: 0o755 });
  }

  // Handle CLAUDE_CODE_PATH
  let claudeCodePathAbsolute = '';
  if (options.claudeCodePath) {
    claudeCodePathAbsolute = path.join(tempRoot, options.claudeCodePath);
    if (options.claudeCodePathExists !== false) {
      fs.mkdirSync(path.dirname(claudeCodePathAbsolute), { recursive: true });
      fs.writeFileSync(claudeCodePathAbsolute, '#!/bin/sh\necho env-claude\n', { mode: 0o755 });
    }
  }

  // The stub uses os.homedir() — we redirect HOME.
  // The stub also uses absolute paths like /opt/homebrew/bin/claude — we
  // intercept fs.existsSync at runtime to redirect absolute candidate paths
  // through tempRoot so they are probed under our sandbox.

  const stubPath = path.join(tempStubDir, 'index.js');
  const script = `
    'use strict';
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const TEMP_ROOT = ${JSON.stringify(tempRoot)};
    const REAL_HOME = ${JSON.stringify(tempHome)};

    // Redirect os.homedir() to tempHome
    const origHomedir = os.homedir.bind(os);
    os.homedir = () => REAL_HOME;

    // Redirect fs.existsSync for absolute paths under known candidate prefixes
    // so that "/opt/homebrew/..." probes land in TEMP_ROOT + "/opt/homebrew/..."
    const origExistsSync = fs.existsSync.bind(fs);
    fs.existsSync = function redirectedExistsSync(p) {
      if (typeof p === 'string' && p.startsWith('/') && !p.startsWith(TEMP_ROOT)) {
        return origExistsSync(path.join(TEMP_ROOT, p));
      }
      return origExistsSync(p);
    };

    // Set the real platform global (simulating frame-fix-wrapper.js behaviour)
    global.__coworkRealPlatform = ${JSON.stringify(realPlatform)};

    const addon = require(${JSON.stringify(stubPath)});

    // resolveClaudeBinaryPath is not exported — call it via the spawn path.
    // We access it by extracting it from the module's internal scope through
    // a trap: override the DIRS.claudeVmRoots to skip vm-root check,
    // then call vm.spawn() with a fake env that triggers the resolution.
    // Simpler: re-export it by loading index.js source in a vm context.
    // Even simpler: call spawn() with an empty command list and capture the
    // resolved binary from the trace log — but that's fragile.
    //
    // Best approach: re-read the source, extract the function body,
    // and evaluate it in a context with the same globals the stub sets up.

    // We already required the module — but resolveClaudeBinaryPath() runs
    // inside spawn(). We'll call spawn() with a dummy env/args to trigger it,
    // then read back the trace log line.

    const logDir = process.env.CLAUDE_LOG_DIR || '';
    if (!logDir) {
      // We need to read the trace log; set a custom log dir
      console.error('CLAUDE_LOG_DIR not set; test infrastructure issue');
      process.exit(3);
    }

    // Call spawn so resolveClaudeBinaryPath() is invoked
    const vm = addon.vm;
    vm.setEventCallbacks({
      onStdout: () => {},
      onStderr: () => {},
      onExit: () => {},
    });
    vm.spawn({
      command: '/nonexistent-command-just-for-path-resolution',
      args: [],
      envVars: {},
      additionalMounts: {},
    }).catch(() => {});

    // Give it a tick to resolve, then read the trace log
    setTimeout(() => {
      try {
        const logContent = fs.readFileSync(path.join(logDir, 'claude-swift-trace.log'), 'utf8');
        const lines = logContent.split('\\n').filter(Boolean);
        const resolvedLine = lines.find(l => l.includes('Resolved Claude binary') || l.includes('falling back to PATH lookup'));
        if (!resolvedLine) {
          console.error('No resolution trace line found');
          console.error('Log tail: ' + lines.slice(-5).join('\\n'));
          process.exit(4);
        }
        // Print the resolved path for the parent to inspect
        console.log('RESOLVED_LINE: ' + resolvedLine);
        process.exit(0);
      } catch (e) {
        console.error('Failed to read trace log: ' + e.message);
        process.exit(5);
      }
    }, 500);
  `;

  const logDir = path.join(tempRoot, 'logs');
  fs.mkdirSync(logDir, { recursive: true });

  const env = {
    ...process.env,
    HOME: tempHome,
    CLAUDE_LOG_DIR: logDir,
    // Remove any real CLAUDE_CODE_PATH
    CLAUDE_CODE_PATH: claudeCodePathAbsolute || '',
    // Force the asar-adapter NOT to require electron (it would fail outside Electron)
    ELECTRON_RUN_AS_NODE: '1',
  };
  if (!claudeCodePathAbsolute) delete env.CLAUDE_CODE_PATH;

  return spawnSync(process.execPath, ['-e', script], {
    cwd: tempRoot,
    env,
    encoding: 'utf8',
    timeout: 10000,
  });
}

// ─── ALTERNATIVE APPROACH: pure-function extraction ───────────────────────────
// The spawn()-based approach is too complex and flaky (process exits, Electron
// deps). Instead, extract resolveClaudeBinaryPath() from the source and run it
// directly in a controlled subprocess with mocked fs.existsSync and os.homedir.

/**
 * Runs resolveClaudeBinaryPath() in isolation by extracting the source and
 * executing it in a subprocess with injected globals.
 *
 * @param {object} t - test context for cleanup
 * @param {string} realPlatform - 'darwin' or 'linux'
 * @param {object} opts
 * @param {string[]} opts.existingPaths - absolute paths that should "exist"
 * @param {string} [opts.claudeCodePath] - value of CLAUDE_CODE_PATH env var (must be in existingPaths to "exist")
 * @param {string} [opts.homeDir] - home dir to inject into os.homedir()
 * @returns {string} the resolved binary path
 */
function extractAndRunResolver(t, realPlatform, opts = {}) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-resolvetest-'));
  t.after(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  const stubSource = fs.readFileSync(
    path.join(REPO_ROOT, 'stubs', '@ant', 'claude-swift', 'js', 'index.js'),
    'utf8'
  );

  // Extract just the resolveClaudeBinaryPath function.
  // We locate it by its declaration and extract until the next top-level function.
  const fnStart = stubSource.indexOf('\nfunction resolveClaudeBinaryPath()');
  if (fnStart === -1) throw new Error('resolveClaudeBinaryPath not found in source');

  // Find the end: next top-level function declaration or end of file.
  const fnEnd = stubSource.indexOf('\n/**', fnStart + 1);
  const fnSource = fnEnd === -1
    ? stubSource.slice(fnStart)
    : stubSource.slice(fnStart, fnEnd);

  const { existingPaths = [], claudeCodePath, homeDir = '/home/testuser' } = opts;

  // Build a standalone script that provides the minimal globals and runs the function
  const script = `
    'use strict';
    const path = require('path');
    const os = require('os');
    const origHomedir = os.homedir.bind(os);
    os.homedir = () => ${JSON.stringify(homeDir)};

    // Inject REAL_PLATFORM (the module-scope const that task 2 must add)
    const REAL_PLATFORM = ${JSON.stringify(realPlatform)};

    // Mock fs.existsSync to return true only for known existing paths
    const _existingPaths = new Set(${JSON.stringify(existingPaths)});
    const fs = {
      existsSync: (p) => _existingPaths.has(p),
      readdirSync: () => { throw new Error('ENOENT'); },
    };

    // Minimal stubs for things the function references
    function trace(msg) { /* no-op */ }

    // DIRS.claudeVmRoots must exist; we skip it (readdirSync throws)
    const DIRS = { claudeVmRoots: [] };

    // CLAUDE_CODE_PATH from env
    if (${JSON.stringify(!!claudeCodePath)}) {
      process.env.CLAUDE_CODE_PATH = ${JSON.stringify(claudeCodePath || '')};
    } else {
      delete process.env.CLAUDE_CODE_PATH;
    }

    ${fnSource}

    // Run and print result
    const result = resolveClaudeBinaryPath();
    console.log(result);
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

  return result.stdout.trim();
}

// ─── TESTS ────────────────────────────────────────────────────────────────────

test('darwin: resolveClaudeBinaryPath returns /opt/homebrew/bin/claude when it exists (Apple Silicon first)', (t) => {
  const result = extractAndRunResolver(t, 'darwin', {
    existingPaths: ['/opt/homebrew/bin/claude', '/usr/local/bin/claude'],
    homeDir: '/home/testuser',
  });
  assert.equal(result, '/opt/homebrew/bin/claude', 'Apple Silicon Homebrew path should be preferred');
});

test('darwin: resolveClaudeBinaryPath returns /usr/local/bin/claude when only Intel path exists', (t) => {
  const result = extractAndRunResolver(t, 'darwin', {
    existingPaths: ['/usr/local/bin/claude'],
    homeDir: '/home/testuser',
  });
  assert.equal(result, '/usr/local/bin/claude', 'Intel Homebrew path should be the fallback');
});

test('darwin: CLAUDE_CODE_PATH override takes priority over candidates', (t) => {
  const customPath = '/custom/bin/claude';
  const result = extractAndRunResolver(t, 'darwin', {
    existingPaths: [customPath, '/opt/homebrew/bin/claude'],
    claudeCodePath: customPath,
    homeDir: '/home/testuser',
  });
  assert.equal(result, customPath, 'CLAUDE_CODE_PATH env var should override candidate list');
});

test('darwin: falls back to "claude" when no candidate exists and CLAUDE_CODE_PATH not set', (t) => {
  const result = extractAndRunResolver(t, 'darwin', {
    existingPaths: [],
    homeDir: '/home/testuser',
  });
  assert.equal(result, 'claude', 'PATH fallback should be returned when no candidate exists');
});

test('linux: resolveClaudeBinaryPath returns ~/.local/bin/claude when it exists', (t) => {
  const homeDir = '/home/testuser';
  const claudePath = homeDir + '/.local/bin/claude';
  const result = extractAndRunResolver(t, 'linux', {
    existingPaths: [claudePath],
    homeDir,
  });
  assert.equal(result, claudePath, 'Linux ~/.local/bin/claude should be returned');
});

test('linux: falls back to "claude" when no candidate exists', (t) => {
  const result = extractAndRunResolver(t, 'linux', {
    existingPaths: [],
    homeDir: '/home/testuser',
  });
  assert.equal(result, 'claude', 'Linux PATH fallback should be returned when no candidate exists');
});
