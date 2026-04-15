# Testing Patterns

**Analysis Date:** 2026-04-15

## Test Framework

**Runner:**
- Node.js built-in `node:test` runner (no external test framework)
- No separate config file; tests are run directly via the `node --test` CLI flag

**Assertion Library:**
- `node:assert/strict` — all assertions use strict equality

**Run Commands:**
```bash
node --test tests/node/current-path/*.test.cjs   # Run all tests (215+ tests, 23 files)
```

No watch mode or coverage command is configured in `package.json`.

## Test File Organization

**Location:**
- Tests are co-located by concern in `tests/node/current-path/`
- Each test file corresponds one-to-one with a stub module file
- Not co-located alongside source files; centralized in `tests/` directory

**Naming:**
- `<module_name>.test.cjs` mirrors the source file name exactly
- Extension is `.cjs` (CommonJS) to match the Node test runner's requirement
- Examples: `session_store.test.cjs` ↔ `stubs/cowork/session_store.js`

**Structure:**
```
tests/
└── node/
    └── current-path/          # All active tests live here
        ├── asar_adapter.test.cjs
        ├── audit_regression.test.cjs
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
        ├── portal_shortcuts.test.cjs
        ├── process_manager.test.cjs
        ├── resume_coordinator.test.cjs
        ├── session_orchestrator.test.cjs
        ├── session_store.test.cjs
        ├── sessions_api.test.cjs
        ├── stream_protocol.test.cjs
        └── transcript_store.test.cjs
```

## Test Structure

**Two suite styles are used — flat `test()` and nested `describe/it`:**

Flat style (most common, used in `asar_adapter.test.cjs`, `process_manager.test.cjs`, `dirs.test.cjs`):
```javascript
const test = require('node:test');
const assert = require('node:assert/strict');

test('isLocalSessionResultChannel matches local session read channels', () => {
  assert.equal(isLocalSessionResultChannel('...LocalAgentModeSessions_$_getSession'), true);
  assert.equal(isLocalSessionResultChannel('...ClaudeCode_$_getStatus'), false);
});
```

Grouped style with `describe/it` (used in `credential_classifier.test.cjs`, `stream_protocol.test.cjs`):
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

**Mock these:**
- `trace` — always pass `() => {}` to silence trace output in tests
- `filterEnv` — inject identity or simple merge `(base, extra) => ({ ...base, ...extra })`
- `createMountSymlinks` — inject `() => true` for success, or a function that captures args
- `resolveClaudeBinaryPath` — inject `() => '/usr/local/bin/claude-real'`
- `translateVmPathStrict` — inject string replacement: `(p) => p.replace('/sessions/demo', '/host/...')`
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

function writeSessionFixture(localAgentRoot, sessionId, relativeDir) {
  const metadataDir = path.join(localAgentRoot, relativeDir);
  fs.mkdirSync(metadataDir, { recursive: true });
  const metadataPath = path.join(metadataDir, sessionId + '.json');
  fs.writeFileSync(metadataPath, JSON.stringify({ sessionId }, null, 2), 'utf8');
  return metadataPath;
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
- Examples: `credential_classifier.test.cjs`, `stream_protocol.test.cjs`, `dirs.test.cjs`

**Integration Tests:**
- Scope: multiple modules wired together with real filesystem
- Approach: create real temp directories, use real `createDirs()`, `createSessionStore()`, `createSessionOrchestrator()` together
- Examples: `asar_adapter.test.cjs` (lines 602–666), `session_orchestrator.test.cjs`, `file_registry.test.cjs`

**Regression Tests:**
- `audit_regression.test.cjs` — dedicated file for regression tests against a known audit baseline
- Tests lock behavioral contracts so refactors can be validated

**E2E Tests:**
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
// assert.rejects for promise rejections
await assert.rejects(
  handler({ sender: { id: 7 } }, '/outside/root/secret.txt'),
  /Unauthorized FileSystem path/   // regex match on error message
);

// Structured error property assertion
await assert.rejects(
  async () => {
    await handler({ sender: { id: 10 } }, 'local_demo', '/workspace/missing.txt');
  },
  (error) => {
    assert.equal(error.code, 'COWORK_FILE_RELINK_REQUIRED');
    assert.equal(error.fileId, 'file_missing');
    assert.equal(error.relinkRequired, true);
    return true;   // return true to pass the predicate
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
Some tests in `session_orchestrator.test.cjs` use `spawnSync` to execute the module in a subprocess and verify it does not crash on load:
```javascript
const { spawnSync } = require('node:child_process');
const result = spawnSync(process.execPath, [SESSION_ORCHESTRATOR_MODULE_PATH], { encoding: 'utf8' });
assert.equal(result.status, 0);
```

---

*Testing analysis: 2026-04-15*
