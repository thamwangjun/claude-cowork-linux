---
phase: "02"
plan: "01"
subsystem: "stubs/frame-fix, stubs/@ant/claude-swift, stubs/@ant/claude-native"
tags: ["macOS", "binary-discovery", "url-opener", "platform-compat", "TDD"]
status: "checkpoint-pending"
dependency_graph:
  requires: []
  provides:
    - "global.__coworkRealPlatform propagated to late-loaded stubs"
    - "macOS binary discovery via macCandidates array in resolveClaudeBinaryPath()"
    - "platform-branched URL opener in AuthRequest.start() (darwin→open, linux→xdg-open)"
    - "NO_MITM_PROXY = true constant in frame-fix-wrapper.js"
  affects:
    - "stubs/@ant/claude-swift/js/index.js — resolveClaudeBinaryPath() darwin branch"
    - "stubs/@ant/claude-native/index.js — AuthRequest.start() opener branch"
    - "stubs/frame-fix/frame-fix-wrapper.js — global.__coworkRealPlatform, NO_MITM_PROXY"
tech_stack:
  added: []
  patterns:
    - "REAL_PLATFORM = global.__coworkRealPlatform || 'linux' pattern extended to claude-swift and claude-native"
    - "platform-branch if (REAL_PLATFORM === 'darwin') {} else {} pattern"
    - "execFile with argument array for OS openers (security constraint, no shell interpolation)"
key_files:
  created:
    - "tests/node/current-path/claude_swift_binary_resolve.test.cjs"
    - "tests/node/current-path/claude_native_platform.test.cjs"
  modified:
    - "stubs/frame-fix/frame-fix-wrapper.js"
    - "stubs/@ant/claude-swift/js/index.js"
    - "stubs/@ant/claude-native/index.js"
decisions:
  - "D-01: macOS candidates ordered Homebrew-first (/opt/homebrew then /usr/local) matching Apple Silicon priority"
  - "D-03: CLAUDE_CODE_PATH env override placed above platform branch, applies to both macOS and Linux"
  - "D-04: platform branch on REAL_PLATFORM (not process.platform, which is spoofed)"
  - "D-07: IIFE patchBridgeForwardEvent() remains unconditional — NO_MITM_PROXY is documentation only"
  - "D-08: NO_MITM_PROXY = true in frame-fix-wrapper.js module scope before spoof getter"
metrics:
  duration: "4 min"
  completed_date: "2026-06-24"
  tasks_completed: 2
  tasks_total: 3
  files_count: 5
---

# Phase 02 Plan 01: First Message — Binary Discovery, Platform Opener, Bridge Semantics Summary

## One-liner

macOS binary discovery (Homebrew-first candidates), platform-branched URL opener (darwin→open, linux→xdg-open), and global.__coworkRealPlatform propagation — 483 tests green, live gate pending.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Wave 0: Write TDD tests (RED) | ed14732 | tests/node/current-path/claude_swift_binary_resolve.test.cjs, tests/node/current-path/claude_native_platform.test.cjs |
| 2 | Implement: global.__coworkRealPlatform + NO_MITM_PROXY, macOS binary candidates, platform URL opener | bbaf5d2 | stubs/frame-fix/frame-fix-wrapper.js, stubs/@ant/claude-swift/js/index.js, stubs/@ant/claude-native/index.js |

## Checkpoint Pending

**Task 3: CHECKPOINT — Live first-message empirical gate on macOS**

This task requires live human verification on macOS hardware. It was intentionally NOT executed by the automated agent.

### What the human must verify

1. **CLI binary resolved:** `grep "Resolved Claude binary" ~/.local/state/claude-cowork/logs/claude-swift-trace.log` shows a macOS candidate path (or `'claude'` PATH fallback without ENOENT).
2. **forwardEvent patched:** `./launch-macos.sh 2>&1 | grep bridge-patch` shows `[bridge-patch] forwardEvent patched on sessions-bridge instance` on startup.
3. **Response visible in UI:** Send a message (e.g., "say hello") and confirm a response text appears — not a spinner that never resolves.
4. **No 401 auth errors:** stdout log does not contain `401` or `OAuth authentication is currently not supported`.
5. **Auth URL (if triggered):** If OAuth is needed, confirm the system browser opens (not an xdg-open error in terminal).

### After GO — human must also

After confirming GO: add a "Phase 2 empirical findings" block to `CLAUDE.md` documenting PROC-02 confirmed live (CLAUDE_CODE_OAUTH_TOKEN auth works end-to-end on macOS), PROC-03 confirmed (enable-cowork.py patch active), A1/A2 assumptions confirmed (forwardEvent patch works on macOS asar).

## What Was Implemented

### frame-fix-wrapper.js

Added two lines immediately after `const REAL_PLATFORM = process.platform` (line 532), before `createDirs()`:

```javascript
global.__coworkRealPlatform = REAL_PLATFORM;  // expose for stubs loaded after spoof
const NO_MITM_PROXY = true;                   // neither macOS nor Linux has a VM MITM proxy
```

Updated the `patchBridgeForwardEvent()` comment block to platform-neutral language referencing `NO_MITM_PROXY`. The IIFE itself remains unconditional (D-07 enforced).

### stubs/@ant/claude-swift/js/index.js

Added module-scope `REAL_PLATFORM` capture after `DIRS` line:
```javascript
const REAL_PLATFORM = global.__coworkRealPlatform || 'linux';
```

Replaced the single `linuxCandidates` block in `resolveClaudeBinaryPath()` with a platform branch. Darwin branch probes:
1. `/opt/homebrew/bin/claude` — Apple Silicon Homebrew (first)
2. `/usr/local/bin/claude` — Intel Homebrew
3. `~/.local/bin/claude`
4. `~/.local/share/mise/shims/claude`
5. `~/.asdf/shims/claude`

`CLAUDE_CODE_PATH` env override applies above the branch (both platforms).

### stubs/@ant/claude-native/index.js

Added module-scope `REAL_PLATFORM` capture after `DIRS` line:
```javascript
const REAL_PLATFORM = global.__coworkRealPlatform || process.platform;
```

Replaced unconditional `execFile('xdg-open', ...)` in `AuthRequest.start()` with:
```javascript
const opener = REAL_PLATFORM === 'darwin' ? 'open' : 'xdg-open';
execFile(opener, [url], (err) => { ... });
```

`ALLOWED_AUTH_ORIGINS` allowlist and argument-array form unchanged.

## Verification Results

```
node --test tests/node/current-path/*.test.cjs
ℹ tests 483
ℹ pass 483
ℹ fail 0
```

All 483 tests pass, including the two new Wave 0 TDD files.

## Deviations from Plan

### Auto-fixed Issues

None.

### Test infrastructure adjustment (Rule 1 — not a deviation, part of RED phase)

The `claude_native_platform.test.cjs` blocked-URL test initially had a subprocess crash (unhandled 'error' event) rather than a clean AssertionError. Added `req.on('error', () => {})` to the test probe script so the EventEmitter error is caught and the test evaluates the assertion properly. This is test infrastructure correctness, not an implementation deviation.

## Known Stubs

None — all three modified files wire real runtime behavior; no placeholder data.

## Threat Flags

No new security-relevant surface introduced beyond what the threat model documented.

| Check | Result |
|-------|--------|
| T-02-01 PATH hijack | Mitigated — macCandidates hard-coded; CLAUDE_CODE_PATH is explicit user override |
| T-02-02 Command injection | Mitigated — execFile with argument array; ALLOWED_AUTH_ORIGINS allowlist unchanged |
| T-02-03 Auth token logging | Confirmed clean — no new env var logging; redactForLogs() not needed in new paths |
| T-02-04 global tamper | Accepted — same reasoning as plan |
| T-02-05 forwardEvent silent fail | Observable via `[bridge-patch] forwardEvent patched` canary; verified at live gate |

## Self-Check: PASSED

- tests/node/current-path/claude_swift_binary_resolve.test.cjs: FOUND
- tests/node/current-path/claude_native_platform.test.cjs: FOUND
- ed14732 (test commit): FOUND
- bbaf5d2 (feat commit): FOUND
- global.__coworkRealPlatform assignment at line 536: FOUND
- NO_MITM_PROXY = true at line 537: FOUND
- macCandidates array in claude-swift/js/index.js: FOUND
- opener variable in claude-native/index.js: FOUND
