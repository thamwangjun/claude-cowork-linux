# Coding Conventions

**Analysis Date:** 2026-04-15

## Naming Patterns

**Files:**
- Use `snake_case` for all stub module files: `session_orchestrator.js`, `credential_classifier.js`, `process_manager.js`
- Use `snake_case` for test files mirroring the module under test: `session_orchestrator.test.cjs`, `credential_classifier.test.cjs`
- Use `kebab-case` for wrapper/entry files: `frame-fix-wrapper.js`, `frame-fix-entry.js`
- Test files use `.test.cjs` extension (CommonJS required for Node test runner)

**Functions:**
- Use `camelCase` for all function names: `createSessionStore()`, `parseJsonLine()`, `normalizeBaseUrl()`
- Factory functions use `create` prefix: `createSessionOrchestrator()`, `createDirs()`, `createFileRegistry()`
- Predicate functions use `is` or `has` prefix: `isPathSafe()`, `isLocalSessionResultChannel()`, `hasAssistantResponse()`
- Derivation helpers use verb prefix: `deriveSessionDirectory()`, `deriveSessionMetadataPath()`

**Variables:**
- Use `camelCase` for all variables: `sessionId`, `localAgentRoot`, `tempRoot`
- Constants use `UPPER_SNAKE_CASE`: `ACTIVE_SESSION_RETENTION_MS`, `DEFAULT_STDIO`, `HIGH_ENTROPY_THRESHOLD`, `ENV_ALLOWLIST`
- Underscore-prefixed private bindings for internal-only use: `_translateVmPathStrict`, `_homeDir`, `_xdgConfigHome`

**Types / Data Shapes:**
- No TypeScript; shapes are documented in JSDoc-style inline comments
- Objects follow camelCase property names: `sessionId`, `cliSessionId`, `userSelectedFolders`
- Error codes use `UPPER_SNAKE_CASE` with namespace prefix: `'COWORK_FILE_RELINK_REQUIRED'`

## Code Style

**Formatting:**
- No formatter config detected (no `.prettierrc`, `.eslintrc`, or `biome.json` in root)
- 2-space indentation consistently used throughout all stub files
- Single quotes for string literals: `require('fs')`, `'use strict'`
- Trailing newlines on all files

**Linting:**
- No linter config detected; code relies on explicit conventions documented in CLAUDE.md
- `'use strict'` directive used in most but not all modules (present in: `stream_protocol.js`, `credential_classifier.js`, `ipc_tap.js`, `eipc_channel.js`, `ipc_overrides.js`, `portal_shortcuts.js`, `session_normalization.js`, `linux_ipc_stubs.js`)
- Modules without `'use strict'`: `session_orchestrator.js`, `process_manager.js`, `dirs.js`, `session_store.js`, `asar_adapter.js`

## Module Structure

**Section Headers:**
Use `// ============================================================================` delimiters with a title and description comment block for each logical section within a file:

```javascript
// ============================================================================
// CREDENTIAL CLASSIFIER
// ============================================================================
// This module protects user privacy by detecting and redacting credentials
// from logs, traces, and IPC messages. It's a critical security component
// that prevents accidental leakage of API keys, tokens, and passwords.
```

**Factory Pattern:**
All modules export via factory functions that accept a deps/options object. Avoid module-level singletons except for constants:

```javascript
function createSessionStore({ localAgentRoot }) {
  // ... internal state ...
  return {
    normalizeSessionRecord,
    observeSessionId,
    resolveMutationSessionId,
  };
}

module.exports = { createSessionStore, detectJsonIndentation, ... };
```

**Dependency Injection:**
Inject all dependencies (fs, path, tracing, external modules) as named options rather than importing them inside function scope, except for Node builtins that are always available:

```javascript
function createProcessManager({
  canonicalizePathForHostAccess,
  filterEnv,
  trace = () => {},
  translateVmPathStrict,
}) { ... }
```

**Class Usage:**
Classes are used sparingly. `MountManager` in `session_orchestrator.js` is an exception, wrapping internal state. Prefer plain factory functions.

## Import Organization

**Order:**
1. Node built-in modules (`fs`, `os`, `path`, `crypto`, `child_process`)
2. Internal project modules (relative `require()` paths)

```javascript
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createFileRegistry } = require('./file_registry.js');
const { createFileWatchManager } = require('./file_watch_manager.js');
```

**Path Aliases:**
- No path aliases; all internal imports use relative paths
- Test files import stubs via `'../../../stubs/cowork/<module>.js'` pattern

## Error Handling

**Strategy:**
- Return structured result objects rather than throwing for recoverable failures:

```javascript
// Pattern used in process_manager.js and session_orchestrator.js
const result = processManager.buildSpawnOptions({ ... });
if (!result.success) {
  // result.error contains string description
  return;
}
```

- Use `onError` callback dependency injection for error propagation to callers:

```javascript
function buildSpawnOptions({ processId, onError, ... }) {
  try {
    // ...
  } catch (error) {
    if (typeof onError === 'function') {
      onError(processId, error.message, error.stack || '');
    }
    return { success: false, error: error.message };
  }
}
```

- Throw errors (with `.code` property) for authorization/security violations:

```javascript
const err = new Error('Unauthorized FileSystem path: ' + resolvedPath);
err.code = 'COWORK_FILE_RELINK_REQUIRED';
err.fileId = fileId;
err.relinkRequired = true;
throw err;
```

- Swallow truly unrecoverable I/O errors silently with empty catch where safe:

```javascript
try {
  fs.mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 });
} catch (e) {}
```

## Logging

**Framework:** Custom `trace()` function (not a library)

**Patterns:**
- Use `trace()` for all debug logging (defined in `stubs/@ant/claude-swift/js/index.js`)
- Prefix stdout logs with module identifier: `[claude-swift]`, `[Cowork]`, `[cowork]`, `[ipc-setup]`
- ALL auth-related env var values must be passed through `redactForLogs()` / `redactCredentials()` before logging
- IPC tap uses `[TRACE]` prefix and writes to `~/.local/state/claude-cowork/logs/claude-swift-trace.log`
- Truncate large payloads before logging: `MAX_PAYLOAD_LENGTH = 4000` chars

```javascript
function trace(msg) {
  const ts = new Date().toISOString();
  const safeMsg = redactForLogs(msg);  // ALWAYS redact before logging
  const line = `[${ts}] ${safeMsg}\n`;
  console.log('[TRACE] ' + safeMsg);
  fs.appendFileSync(TRACE_FILE, line, { mode: 0o600 });
}
```

## Comments

**When to Comment:**
- Every file has a module-level block explaining purpose, key behaviors, and subsystems
- Each function has a single-line or multi-line comment explaining the *why*, not just *what*
- Historical bug fixes are explained with inline comments referencing the root cause

**Comment Style:**
```javascript
function deriveSessionDirectory(configDirPath) {
  // Extract session directory from CLAUDE_CONFIG_DIR by removing the
  // trailing '.claude' component.
  // Example: /path/to/session/.claude -> /path/to/session
  ...
}
```

**Security annotations:**
- Security-sensitive lines are annotated with `// SECURITY:` prefix
- OAuth compliance notes use `// OAUTH COMPLIANCE:` prefix
- Privacy guards use `// PRIVACY:` prefix

## Function Design

**Size:** Functions are focused and short (typically under 30 lines). Complex orchestration is split into named helper functions.

**Parameters:** Prefer a single options object for functions with 3+ parameters. Use positional args only for well-established 1-2 arg functions.

**Return Values:**
- Pure utilities return values directly
- Operations that can fail return `{ success: boolean, error?: string, ...result }`
- Factory functions return plain objects with named methods (not classes)
- Predicates return `boolean`

## Security Conventions

- Always use `execFile`/`spawn` with argument arrays, never string interpolation in shell commands
- Validate paths with `isPathSafe()` before any filesystem operation on user-supplied paths
- Allowlist environment variables (`ENV_ALLOWLIST`) before passing to spawned processes
- Log file permissions: `0o600` for trace log, `0o700` for log directory
- Never log credential values unredacted; always pass through `redactCredentials()`

---

*Convention analysis: 2026-04-15*
