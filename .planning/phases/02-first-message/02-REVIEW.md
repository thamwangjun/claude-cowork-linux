---
phase: 02-first-message
reviewed: 2026-06-24T00:00:00Z
depth: standard
files_reviewed: 5
files_reviewed_list:
  - tests/node/current-path/claude_swift_binary_resolve.test.cjs
  - tests/node/current-path/claude_native_platform.test.cjs
  - stubs/frame-fix/frame-fix-wrapper.js
  - stubs/@ant/claude-swift/js/index.js
  - stubs/@ant/claude-native/index.js
findings:
  critical: 2
  warning: 6
  info: 2
  total: 10
status: issues_found
---

# Phase 02: Code Review Report

**Reviewed:** 2026-06-24T00:00:00Z
**Depth:** standard
**Files Reviewed:** 5
**Status:** issues_found

## Summary

Five files reviewed covering the macOS binary-resolver and platform-opener additions (task 2 of phase 02-01), plus the full swift stub, native stub, and frame-fix-wrapper that they live inside. The binary-resolver and platform-opener changes themselves are functionally correct and well-tested. The defects found are: two critical bugs in the existing `installSdk()` implementation (path-traversal bypass via unvalidated `version` component, TOCTOU on the access → symlink window) and a signature mismatch between `vm.setEventCallbacks()` and the test harness that exercises it. Six warnings cover a dead test helper, fragile test extraction, global prototype mutation risks, a missing `unref()` on a detached spawn, and a stdin-write type inconsistency.

---

## Critical Issues

### CR-01: `installSdk()` filesystem path built from unvalidated `version` component

**File:** `stubs/@ant/claude-swift/js/index.js:1187`

**Issue:** `targetDir` is computed as `path.join('/', subpath, version)` where `version` is caller-supplied and only sanitised via `encodeURIComponent` in the download URL — not in the filesystem path. A version string containing `..` segments (e.g. `"../../usr/local/bin"`) traverses outside the intended directory. The guard at line 1190 (`!targetDir.startsWith(claudeConfigRoot + '/')`) is the only line of defence, and it runs _after_ the join, meaning the traversal is fully constructed in memory. On systems where `claudeConfigRoot` is `/home/user/.config/Claude`, any version containing enough `../..` segments escapes the check because the final resolved path no longer starts with the required prefix.

Additionally, `subpath` (also caller-supplied) receives the same treatment: it is joined directly onto `/` with no allowlist or segment validation before the `startsWith` guard.

**Fix:**
```javascript
// Add after the subpath/version arguments are received:
function _isValidSemverOrSlug(s) {
  // Allow semver (1.2.3) and simple slug chars only; no path separators
  return typeof s === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(s);
}

if (!_isValidSemverOrSlug(version)) {
  trace('vm.installSdk() REJECTED: invalid version string: ' + String(version).substring(0, 40));
  return { success: false, error: 'Invalid version string' };
}
// subpath comes from the asar and is expected to be a relative path like
// "local-agent-mode-sessions/claude-code-sdk-releases/darwin-arm64".
// Validate it contains no .. segments:
const _resolvedSubpath = path.resolve('/', subpath);  // normalise
const _resolvedTarget = path.join(_resolvedSubpath, version);
if (!_resolvedTarget.startsWith(claudeConfigRoot + '/')) {
  trace('vm.installSdk() REJECTED: subpath resolves outside Claude config: ' + _resolvedTarget);
  return { success: false, error: 'Install path outside allowed directory' };
}
const targetDir = _resolvedTarget;
const targetBin = path.join(targetDir, 'claude');
```

---

### CR-02: `vm.setEventCallbacks()` positional-vs-object signature mismatch causes silent callback failure

**File:** `stubs/@ant/claude-swift/js/index.js:1161`

**Issue:** The `vm.setEventCallbacks` method inside the `vm` object (line 1161) declares a positional signature:

```javascript
setEventCallbacks: (onStdout, onStderr, onExit, onError, onNetworkStatus, onApiReachability) => {
```

However, the test harness in `claude_swift_binary_resolve.test.cjs` (lines 134–138) calls it with a single object:

```javascript
vm.setEventCallbacks({
  onStdout: () => {},
  onStderr: () => {},
  onExit: () => {},
});
```

This is also consistent with how the asar's `LocalAgentModeSessionManager` passes callbacks in modern versions (single options object). With the positional signature, `self._onStdout` is set to the entire `{ onStdout, onStderr, onExit }` object (not a function). Every subsequent call to `self._onStdout(processState.id, line)` throws `TypeError: self._onStdout is not a function`, silently swallowed by the process error handler, meaning stdout is never forwarded to the asar — the session appears to receive no output.

The top-level `setEventCallbacks` method at line 1541 has the same positional signature and the same exposure.

**Fix:**
```javascript
setEventCallbacks: (onStdoutOrCallbacks, onStderr, onExit, onError, onNetworkStatus, onApiReachability) => {
  // Support both positional args (legacy) and single-object form (current asar)
  let _stdout, _stderr, _exit, _error, _netStatus, _apiReach;
  if (onStdoutOrCallbacks && typeof onStdoutOrCallbacks === 'object' &&
      typeof onStdoutOrCallbacks.onStdout === 'function') {
    ({ onStdout: _stdout, onStderr: _stderr, onExit: _exit,
       onError: _error, onNetworkStatus: _netStatus,
       onApiReachability: _apiReach } = onStdoutOrCallbacks);
  } else {
    [_stdout, _stderr, _exit, _error, _netStatus, _apiReach] =
      [onStdoutOrCallbacks, onStderr, onExit, onError, onNetworkStatus, onApiReachability];
  }
  trace('vm.setEventCallbacks() CALLED with callbacks: stdout=' + !!_stdout + ' stderr=' + !!_stderr + ' exit=' + !!_exit);
  self._onStdout = _stdout;
  self._onStderr = _stderr;
  self._onExit   = _exit;
  self._onError  = _error;
  self._onNetworkStatus = _netStatus;
  self._onApiReachability = _apiReach;
},
```
Apply the same dual-signature handling to the top-level `setEventCallbacks` at line 1541.

---

## Warnings

### WR-01: `runBinaryResolveProbe` is unreachable dead code in the test file

**File:** `tests/node/current-path/claude_swift_binary_resolve.test.cjs:36`

**Issue:** `runBinaryResolveProbe` is a fully-implemented 150-line function that spawns a subprocess, sets up a temp directory, redirects `fs.existsSync`, and reads a trace log. It is never called. All six test cases use `extractAndRunResolver` instead. The comment block starting at line 189 ("ALTERNATIVE APPROACH: pure-function extraction") confirms the shift but leaves the original function in place. Dead test code carries maintenance cost: it must be updated alongside stub changes or it silently rots and misleads future reviewers.

**Fix:** Delete lines 36–187 (the `runBinaryResolveProbe` function and its JSDoc). The comment at line 189–192 should also be removed since the "alternative" is now the only approach.

---

### WR-02: `extractAndRunResolver` function-end detection breaks when the next block is not `\n/**`

**File:** `tests/node/current-path/claude_swift_binary_resolve.test.cjs:219-226`

**Issue:**
```javascript
const fnEnd = stubSource.indexOf('\n/**', fnStart + 1);
const fnSource = fnEnd === -1
  ? stubSource.slice(fnStart)
  : stubSource.slice(fnStart, fnEnd);
```

If `resolveClaudeBinaryPath` is not immediately followed by a JSDoc comment (`\n/**`), `fnEnd` is `-1` and the entire remainder of the file is injected into the subprocess — including top-level `require()` calls for Electron and other modules that cannot load outside Electron, causing an opaque `MODULE_NOT_FOUND` or `ELECTRON_RUN_AS_NODE` error with no indication of what went wrong. The `fnEnd === -1` branch is described as a fallback, but it is silently dangerous.

**Fix:** Use brace-depth counting (same approach used in `claude_native_platform.test.cjs`) to find the closing `}` of `resolveClaudeBinaryPath`, or mark the function with a sentinel comment and search for that instead:
```javascript
// In index.js, after resolveClaudeBinaryPath's closing brace:
// /* END resolveClaudeBinaryPath */

// In the test:
const sentinelEnd = stubSource.indexOf('/* END resolveClaudeBinaryPath */', fnStart);
if (sentinelEnd === -1) throw new Error('resolveClaudeBinaryPath end sentinel missing');
const fnSource = stubSource.slice(fnStart, sentinelEnd);
```

---

### WR-03: `patchBridgeForwardEvent` mutates `EventEmitter.prototype.on` globally before restoration

**File:** `stubs/frame-fix/frame-fix-wrapper.js:159-224`

**Issue:** The IIFE replaces `EventEmitter.prototype.on` for every emitter in the process. The restoration at line 221 (`EventEmitter.prototype.on = origOn`) fires only after the condition on line 163 matches — i.e., when any emitter calls `.on('remote_session_start', ...)` AND that emitter has a `forwardEvent` method. During the window between module load and that first match, all `.on()` calls on all EventEmitters go through the patched version. If an unrelated emitter (e.g., a Node.js `net.Socket` or a third-party library) happens to have a `forwardEvent` method and subscribes to `remote_session_start`, the bridge patch is applied to the wrong object, `patched` is set to `true`, and the real bridge never gets patched. The original is then restored immediately, leaving the bridge unpatched.

**Fix:** Add a tighter identity check before applying the patch. The bridge class has known structural markers (e.g., `activeSessions` Map). A simple `typeof this.activeSessions === 'object'` guard raises the bar significantly:
```javascript
if (!patched &&
    event === 'remote_session_start' &&
    typeof this.forwardEvent === 'function' &&
    this.activeSessions instanceof Map) {   // bridge-specific marker
  // ... patch
}
```

---

### WR-04: `revealInFinder` in `claude-native/index.js` uses detached `spawn` without `unref()`

**File:** `stubs/@ant/claude-native/index.js:198`

**Issue:**
```javascript
spawn('xdg-open', [revealDir], { detached: true, stdio: 'ignore' });
```

`detached: true` is intended to let the child outlive the parent, but without calling `.unref()` on the returned `ChildProcess`, the event loop in the Electron main process is kept alive by the `xdg-open` child reference. On slow file managers (Nautilus on large directories) this can delay app shutdown. All other file-open calls in the codebase (`openFile`, `previewFile`) use `execFile` with a callback.

**Fix:**
```javascript
const child = spawn('xdg-open', [revealDir], { detached: true, stdio: 'ignore' });
child.unref();
```

---

### WR-05: `writeToProcess` calls `Buffer.byteLength(data)` without type guard at line 1982

**File:** `stubs/@ant/claude-swift/js/index.js:1982`

**Issue:** Inside `_attachProcessListeners`, the trace call on line 1982:
```javascript
trace('Sending ' + Buffer.byteLength(data) + ' bytes to stdin of process ' + id);
```
calls `Buffer.byteLength(data)` where `data` is the raw value passed to `writeToProcess`. `Buffer.byteLength` throws `TypeError: The "string" argument must be one of type string or an instance of Buffer or TypedArray` for other types (e.g., a plain object or `null`). The caller `writeToProcess` at line 1960 already correctly coerces via `Buffer.byteLength(String(data), 'utf8')` for the size accounting — the same coercion is missing at line 1982.

**Fix:**
```javascript
trace('Sending ' + (Buffer.isBuffer(data) ? data.length : Buffer.byteLength(String(data), 'utf8')) + ' bytes to stdin of process ' + id);
```

---

### WR-06: `installSdk()` TOCTOU between `fs.accessSync` check and `fs.symlinkSync` write (macOS branch)

**File:** `stubs/@ant/claude-swift/js/index.js:1196-1214`

**Issue:** The macOS branch (lines 1196–1222) performs:
1. `fs.accessSync(targetBin, fs.constants.X_OK)` — existence+execute check
2. `fs.accessSync(path.join(targetDir, '.verified'))` — verification marker check
3. If both pass, return early (already installed)
4. Otherwise: `fs.mkdirSync(targetDir)`, `fs.unlinkSync(targetBin)` (best-effort), `fs.symlinkSync(resolvedBin, targetBin)`

Between steps 2 and 4 an attacker (or concurrent process) can replace `targetBin` with a symlink to an arbitrary path. The subsequent `fs.unlinkSync` removes the symlink, but if that fails silently (e.g., EPERM), `fs.symlinkSync` then fails with EEXIST, and the original attacker symlink remains. The function returns `{ success: false }` but the corrupted symlink is left in place.

This is lower severity than CR-01 because `targetDir` must already be inside `claudeConfigRoot` (guarded by the `startsWith` check), but the write can still corrupt the targeted directory.

**Fix:** Use an exclusive `O_EXCL` open or write to a temp path then rename atomically:
```javascript
const tmpBin = targetBin + '.tmp.' + process.pid;
try { fs.unlinkSync(tmpBin); } catch {}
fs.symlinkSync(resolvedBin, tmpBin);
fs.renameSync(tmpBin, targetBin);   // atomic on same filesystem
```

---

## Info

### IN-01: `claude_native_platform.test.cjs` brace-depth class extractor fails on `{}`/`}` inside string literals

**File:** `tests/node/current-path/claude_native_platform.test.cjs:44-55`

**Issue:** The class-end finder iterates character by character, incrementing `depth` on `{` and decrementing on `}`. String literals and template literals in the class body that contain `{` or `}` corrupt the depth count, causing the extractor to find the wrong closing brace. The `AuthRequest` class body currently contains no bare braces inside strings, so tests pass, but any future edit that adds a string with `{}` breaks extraction with a confusing syntax error in the subprocess.

**Fix:** Use the approach the binary-resolver test uses (`indexOf('\n/**')` sentinel) or restrict extraction to known-stable structural markers:
```javascript
// Simpler: use indexOf of the next top-level declaration after the class
const classEnd = stubSource.indexOf('\n// ===', classStart + 1);
```
This is more robust against string content changes.

---

### IN-02: `frame-fix-wrapper.js` EXDEV `fs.rename` fallback swallows `fs.unlink` errors

**File:** `stubs/frame-fix/frame-fix-wrapper.js:703-706`

**Issue:**
```javascript
writeStream.on('close', () => {
  fs.unlink(oldPath, () => callback(null));  // ← error silently ignored
});
```

If `fs.unlink(oldPath)` fails (e.g., EPERM on a read-only mount), `callback(null)` is called indicating success even though the source file was not removed. The caller receives `null` error and may proceed on the assumption the rename completed, leaving the source file behind. This is a subtle semantic violation of the `rename` contract (atomically move, not copy).

**Fix:**
```javascript
writeStream.on('close', () => {
  fs.unlink(oldPath, (unlinkErr) => callback(unlinkErr || null));
});
```

---

_Reviewed: 2026-06-24T00:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
