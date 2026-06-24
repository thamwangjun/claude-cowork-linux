# Testing Patterns

**Analysis Date:** 2026-06-24

## Test Framework

**Runner:**
- Node.js built-in `node:test` runner (no external test framework)
- No separate config file; tests are run directly via the `node --test` CLI flag

**Assertion Library:**
- `node:assert/strict` — all assertions use strict equality

**Run Commands:**
```bash
node --test tests/node/current-path/*.test.cjs   # Run all tests (~456 tests, 29 files)
```

No watch mode or coverage command is configured in `package.json` (the `package.json` has only `devDependencies`, no `scripts`).

## Test File Organization

**Location:**
- Tests are centralized in `tests/node/current-path/`
- Each test file corresponds one-to-one with a stub module file
- Not co-located alongside source files

**Naming:**
- `<module_name>.test.cjs` mirrors the source file name exactly
- Extension is `.cjs` (CommonJS) to match the Node test runner's requirement
- Examples: `session_store.test.cjs` ↔ `stubs/cowork/session_store.js`
- Cross-cutting suites without a 1:1 module: `audit_regression.test.cjs`, `security_hardening.test.cjs`

**Structure:**
```
tests/
├── Dockerfile.test            # Docker-based install test environment
├── test-install-paths.sh      # Shell script for install-time path validation
└── node/
    └── current-path/          # All active Node tests live here
        ├── asar_adapter.test.cjs
        ├── audit_regression.test.cjs
        ├── auto_permissions_cap.test.cjs
        ├── bridge_canary.test.cjs
        ├── bridge_credentials.test.cjs
        ├── claude_swift_mount_path.test.cjs
        ├── claude_swift_resume_retry.test.cjs
        ├── credential_classifier.test.cjs
        ├── dirs.test.cjs
        ├── eipc_channel.test.cjs
        ├── file_identity.test.cjs
        ├── file_registry.test.cjs
        ├── file_watch_manager.test.cjs
        ├── frame_fix_wrapper.test.cjs
        ├── ipc_overrides.test.cjs
        ├── ipc_tap.test.cjs
        ├── mount_root_bound.test.cjs
        ├── portal_shortcuts.test.cjs
        ├── process_manager.test.cjs
        ├── resume_coordinator.test.cjs
        ├── scheduled_task_gate.test.cjs
        ├── security_hardening.test.cjs
        ├── session_orchestrator.test.cjs
        ├── session_store.test.cjs
        ├── sessions_api.test.cjs
        ├── startup_check.test.cjs
        ├── stream_protocol.test.cjs
        ├── tool_preflight_policy.test.cjs
        └── transcript_store.test.cjs
```

## Test Structure

**Two suite styles are used — flat `test()` and nested `describe/it`:**

The `describe/it` style is now the dominant style for newer/security modules (used in `credential_classifier`, `stream_protocol`, `eipc_channel`, `ipc_tap`, `portal_shortcuts`, `auto_permissions_cap`, `bridge_canary`, `mount_root_bound`, `scheduled_task_gate`, `security_hardening`, `startup_check`, `tool_preflight_policy`, `audit_regression`). The flat `test()` style remains in older module tests (`asar_adapter`, `process_manager`, `dirs`, `session_store`, etc.).

Flat style:
```javascript
const test = require('node:test');
const assert = require('node:assert/strict');

test('isLocalSessionResultChannel matches local session read channels', () => {
  assert.equal(isLocalSessionResultChannel('...LocalAgentModeSessions_$_getSession'), true);
  assert.equal(isLocalSessionResultChannel('...ClaudeCode_$_getStatus'), false);
});
```

Grouped style with `describe/it`:
```javascript
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

describe('shannonEntropy', () => {
  it('returns 0 for empty string', () => {
    assert.strictEqual(shannonEntropy(''), 0);
  });

  it('returns higher entropy for random-looking strings', () => {
    const high = shannonEntropy('aB3xZ9qW7mK2pR5');
    assert.ok(high > 3.0, 'Expected > 3.0, got ' + high);
  });
});
```

**Setup / Teardown:**
- Use `t.after()` for cleanup, not `beforeEach`/`afterEach`
- Temp directories are created in the test body and cleaned up via `t.after()`

```javascript
function createTempDir(t) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-asar-adapter-'));
  t.after(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });
  return tempRoot;
}

test('rewriteAliasedFilePath remaps stale historical repo paths when target exists', (t) => {
  const tempRoot = createTempDir(t);  // t passed in to register cleanup
  // ...
});
```

## Mocking

**Framework:** No mock library. Dependencies are injected as plain function arguments.

**Pattern — inject fake implementations:**
All modules use factory functions with dependency injection, making tests simple: pass test doubles directly into the factory:

```javascript
// From session_orchestrator.test.cjs
function createOrchestrator(overrides) {
  return createSessionOrchestrator({
    appSupportRoot: '/app/support',
    canonicalizePathForHostAccess: (inputPath) => (
      inputPath.startsWith('/sessions/demo')
        ? inputPath.replace('/sessions/demo', '/host/sessions/demo')
        : inputPath
    ),
    createMountSymlinks: () => true,
    filterEnv: (baseEnv, additionalEnv) => ({ ...baseEnv, ...additionalEnv }),
    findSessionName: () => 'demo',
    resolveClaudeBinaryPath: () => '/usr/local/bin/claude-real',
    trace: () => {},   // silent trace in tests
    ...overrides,      // callers override specific deps per-test
  });
}
```

**Pattern — spy via closure:**
```javascript
test('wrapHandler marks start/getSession activity in the session store', async () => {
  const observed = [];
  const adapter = createAsarAdapter({
    sessionStore: {
      observeSessionId(sessionId) {
        observed.push(['id', sessionId]);   // capture calls
      },
    },
  });

  await startHandler();
  assert.deepEqual(observed, [['id', 'local_started']]);
});
```

**Pattern — fake timers via injected clock:**
TTL/timer-based modules (`auto_permissions_cap.js`) inject `capMs` and a `log`/clock dependency so tests can drive deterministic timeout behavior without wall-clock waits.

**Mock these:**
- `trace` / `log` — pass `() => {}` to silence output in tests
- `filterEnv` — inject identity or simple merge `(base, extra) => ({ ...base, ...extra })`
- `createMountSymlinks` — inject `() => true` for success, or a capturing function
- `resolveClaudeBinaryPath` — inject `() => '/usr/local/bin/claude-real'`
- `translateVmPathStrict` — inject string replacement
- `now` — inject `() => '2026-03-14T12:00:00.000Z'` for deterministic timestamps
- `idFactory` — inject `() => 'file_fixed'` for deterministic IDs

**Do not mock these:**
- `fs`, `path`, `os` — use real filesystem with `os.tmpdir()` temp directories
- `createDirs()` — use real implementation with injected `homeDir` and `env`

## Fixtures and Factories

**Test Data Pattern:**
Tests use shared factory helper functions defined at the top of each test file. These create temp directories and write fixture files:

```javascript
// From session_store.test.cjs
function createTempRoot(t) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-session-store-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  return tempRoot;
}

function writeTranscript(sessionDirectory, projectKey, cliSessionId, lines) {
  const transcriptDir = path.join(sessionDirectory, '.claude', 'projects', projectKey);
  fs.mkdirSync(transcriptDir, { recursive: true });
  fs.writeFileSync(
    path.join(transcriptDir, cliSessionId + '.jsonl'),
    lines.join('\n') + '\n',
    'utf8'
  );
}
```

**Location:**
- Fixture helpers are defined inline in each test file, not in a shared fixtures directory
- No external fixture files; all test data is created programmatically

## Coverage

**Requirements:** None enforced. No coverage tool configured.

**View Coverage:** Not configured. Run tests manually and inspect output:
```bash
node --test tests/node/current-path/*.test.cjs
```

## Test Types

**Unit Tests:**
- Scope: single function or module in isolation
- Approach: inject all dependencies; no side effects outside temp dirs
- Examples: `credential_classifier.test.cjs`, `stream_protocol.test.cjs`, `dirs.test.cjs`, `tool_preflight_policy.test.cjs`

**Integration Tests:**
- Scope: multiple modules wired together with real filesystem
- Approach: create real temp directories, use real `createDirs()`, `createSessionStore()`, `createSessionOrchestrator()` together
- Examples: `asar_adapter.test.cjs`, `session_orchestrator.test.cjs`, `file_registry.test.cjs`

**Regression / Security Tests:**
- `audit_regression.test.cjs` — regression tests against a known audit baseline; locks behavioral contracts so refactors can be validated
- `security_hardening.test.cjs` — cross-cutting security assertions across modules
- `bridge_canary.test.cjs`, `mount_root_bound.test.cjs`, `scheduled_task_gate.test.cjs`, `auto_permissions_cap.test.cjs` — test the security-gate predicates and refusal paths

**Startup Self-Test:**
- `startup_check.test.cjs` — validates the wrapper startup self-test rails (`stubs/cowork/startup_check.js`)

**E2E / Install Tests:**
- `tests/test-install-paths.sh` — shell script for install-time path validation
- `tests/Dockerfile.test` — Docker-based test environment for install testing
- No browser/Electron E2E tests

## Common Patterns

**Async Testing:**
```javascript
test('wrapHandler normalizes getSession results through the orchestrator', async () => {
  const adapter = createAsarAdapter({ sessionOrchestrator: { ... } });
  const handler = adapter.wrapHandler('...getSession', async () => ({ sessionId: 'local_demo' }));

  const result = await handler();   // await async handler directly
  assert.equal(result.normalized, true);
});
```

**Error Testing:**
```javascript
// assert.rejects for promise rejections, regex match on message
await assert.rejects(
  handler({ sender: { id: 7 } }, '/outside/root/secret.txt'),
  /Unauthorized FileSystem path/
);

// Structured error property assertion via predicate returning true
await assert.rejects(
  async () => { await handler({ sender: { id: 10 } }, 'local_demo', '/workspace/missing.txt'); },
  (error) => {
    assert.equal(error.code, 'COWORK_FILE_RELINK_REQUIRED');
    assert.equal(error.fileId, 'file_missing');
    assert.equal(error.relinkRequired, true);
    return true;
  }
);
```

**Spy via captured array:**
```javascript
const seenSessionIds = [];
const handler = adapter.wrapHandler('...sendMessage', async (sessionId, messageText) => {
  seenSessionIds.push(sessionId);
  return { sessionId, messageText };
});

await handler('local_duplicate', 'hello');
assert.deepEqual(seenSessionIds, ['local_active']);
```

**Child process testing:**
Some tests use `spawnSync` to execute a module in a subprocess and verify it does not crash on load:
```javascript
const { spawnSync } = require('node:child_process');
const result = spawnSync(process.execPath, [SESSION_ORCHESTRATOR_MODULE_PATH], { encoding: 'utf8' });
assert.equal(result.status, 0);
```

---

*Testing analysis: 2026-06-24*
