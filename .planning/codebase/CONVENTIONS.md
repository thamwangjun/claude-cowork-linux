# Coding Conventions

**Analysis Date:** 2026-06-24

## Naming Patterns

**Files:**
- Use `snake_case` for all stub module files: `session_orchestrator.js`, `credential_classifier.js`, `process_manager.js`, `tool_preflight_policy.js`, `scheduled_task_gate.js`
- Use `snake_case` for test files mirroring the module under test: `session_orchestrator.test.cjs`, `credential_classifier.test.cjs`
- Use `kebab-case` for wrapper/entry files: `frame-fix-wrapper.js`, `frame-fix-entry.js`
- Test files use `.test.cjs` extension (CommonJS required for Node test runner)

**Functions:**
- Use `camelCase` for all function names: `createSessionStore()`, `parseJsonLine()`, `normalizeBaseUrl()`
- Factory functions use `create` prefix: `createSessionOrchestrator()`, `createDirs()`, `createFileRegistry()`, `createAutoPermissionsCap()`
- Predicate functions use `is`/`has`/`should` prefix: `isPathSafe()`, `isLocalSessionResultChannel()`, `hasAssistantResponse()`, `shouldAutoApprovePermission()`
- Derivation helpers use verb prefix: `deriveSessionDirectory()`, `deriveSessionMetadataPath()`

**Variables:**
- Use `camelCase` for all variables: `sessionId`, `localAgentRoot`, `tempRoot`
- Constants use `UPPER_SNAKE_CASE`: `ACTIVE_SESSION_RETENTION_MS`, `DEFAULT_STDIO`, `HIGH_ENTROPY_THRESHOLD`, `ENV_ALLOWLIST`, `DEFAULT_CAP_MS`, `READ_SET`
- Underscore-prefixed private bindings for internal-only use: `_translateVmPathStrict`, `_homeDir`, `_xdgConfigHome`

**Types / Data Shapes:**
- No TypeScript; shapes are documented in JSDoc-style inline comments
- Objects follow camelCase property names: `sessionId`, `cliSessionId`, `userSelectedFolders`
- Error codes use `UPPER_SNAKE_CASE` with namespace prefix: `'COWORK_FILE_RELINK_REQUIRED'`

## Code Style

**Formatting:**
- No formatter config detected (no `.prettierrc`, `.eslintrc`, `biome.json`, or `.editorconfig` in root)
- 2-space indentation consistently used throughout all stub files
- Single quotes for string literals: `require('fs')`, `'use strict'`
- Trailing newlines on all files

**Linting:**
- No linter config detected; code relies on explicit conventions documented in CLAUDE.md
- `'use strict'` is the standard for newer (security-focused) modules but is NOT universal
  - Present in: `scheduled_task_gate.js`, `tool_preflight_policy.js`, `auto_permissions_cap.js`, `bridge_canary.js`, `mount_root_bound.js`, `startup_check.js`, `stream_protocol.js`, `credential_classifier.js`, `ipc_tap.js`, `eipc_channel.js`, `ipc_overrides.js`, `portal_shortcuts.js`, `session_normalization.js`, `linux_ipc_stubs.js`, `scheduled_task_gate.js`
  - Absent in older modules: `session_orchestrator.js`, `process_manager.js`, `dirs.js`, `session_store.js`, `asar_adapter.js`, `env_filter.js`, `file_registry.js`, `file_identity.js`, `file_watch_manager.js`, `resume_coordinator.js`, `sessions_api.js`, `transcript_store.js`
  - When adding new modules, prefer `'use strict'` at the top.

## Module Structure

**Section Headers:**
Use `// ====...` delimiters (length varies, ~63-80 chars) with a title and a descriptive comment block for each logical section within a file. Newer modules include a multi-paragraph rationale block explaining the security/threat model and "rails not barriers" intent:

```javascript
// ============================================================
// Tool preflight path policy (Phase 5 — predicate)
// ============================================================
// When the auto-permissions toggle is on (and within the Phase 2 TTL
// cap), this predicate decides whether a given tool invocation is
// eligible for auto-approval. Anything that fails the predicate must
// fall through to the asar's manual prompt.
```

**Factory Pattern:**
All modules export via factory functions that accept a deps/options object. Avoid module-level singletons except for constants. Closure-private state is preferred — do not export state-setting functions:

```javascript
function createAutoPermissionsCap({ capMs = DEFAULT_CAP_MS, log = console.log } = {}) {
  // ... closure-private timers/state ...
  return { /* named methods only */ };
}
module.exports = { createAutoPermissionsCap, ... };
```

**Dependency Injection:**
Inject all dependencies (fs, path, tracing, external modules) as named options rather than importing them inside function scope, except for Node builtins that are always available. Provide safe defaults for optional deps (`trace = () => {}`, `log = console.log`):

```javascript
function createProcessManager({
  canonicalizePathForHostAccess,
  filterEnv,
  trace = () => {},
  translateVmPathStrict,
}) { ... }
```

**Class Usage:**
Classes are used sparingly. `MountManager` in `session_orchestrator.js` is an exception, wrapping internal state. Prefer plain factory functions returning objects with named methods.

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

- For security gates that must deny, return a refused-handler / refusal result rather than silently passing through (see `scheduled_task_gate.js`, `tool_preflight_policy.js`). Default to deny when reachability cannot be statically proven.

- Swallow truly unrecoverable I/O errors silently with empty catch where safe:

```javascript
try {
  fs.mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 });
} catch (e) {}
```

## Logging

**Framework:** Custom `trace()` function (not a library); newer modules accept an injected `log` dependency defaulting to `console.log`.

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
- Newer security modules include a threat-model rationale and an explicit "rails not barriers" statement describing why a default is opinionated but user-overridable
- Each function has a single- or multi-line comment explaining the *why*, not just *what*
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
- Validate paths with `isPathSafe()` before any filesystem operation on user-supplied paths; use realpath-based containment checks for tool path-arg policy (`tool_preflight_policy.js`)
- Allowlist environment variables (`ENV_ALLOWLIST` / `env_filter.js`) before passing to spawned processes
- Allowlist tools for auto-approval (`READ_SET` in `tool_preflight_policy.js`); default to manual prompt for anything with exec/write/network affordances
- Bound upstream-default drift with TTL caps (`auto_permissions_cap.js`) rather than trusting permissive defaults
- Default to deny for IPC mutations whose bridge-reachability cannot be statically proven (`scheduled_task_gate.js`)
- Log file permissions: `0o600` for trace log, `0o700` for log directory
- Never log credential values unredacted; always pass through `redactCredentials()`

---

*Convention analysis: 2026-06-24*
