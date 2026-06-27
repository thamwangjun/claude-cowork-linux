---
phase: "02"
plan: "02"
subsystem: "frame-fix"
tags: [bridge-patch, logging, trace, gap-closure]
dependency_graph:
  requires: ["02-01"]
  provides: ["bridge-patch-trace-visibility"]
  affects: ["stubs/frame-fix/frame-fix-wrapper.js"]
tech_stack:
  added: []
  patterns: ["file-write tracing", "structural guard on EventEmitter detection"]
key_files:
  created: []
  modified:
    - stubs/frame-fix/frame-fix-wrapper.js
decisions:
  - "_bridgeTrace uses fs.appendFileSync with { mode: 0o600 } to match trace log security posture"
  - "activeSessions instanceof Map guard prevents false-positive patching on unrelated EventEmitter instances"
  - "All 6 bridge-patch console.log/warn calls replaced — no stdout-only fallback retained"
metrics:
  duration: "5min"
  completed: "2026-06-27"
  tasks_completed: 2
  files_modified: 1
---

# Phase 02 Plan 02: Bridge-Patch Log Visibility Summary

## One-liner

Bridge-patch events now written to `claude-swift-trace.log` via `_bridgeTrace()` so they survive `open -a` stdout discard; detection guard tightened with `instanceof Map` check.

## What Was Built

Added a `_bridgeTrace(msg)` file-writing helper to `stubs/frame-fix/frame-fix-wrapper.js` that appends timestamped `[bridge-patch]` entries to `~/.local/state/claude-cowork/logs/claude-swift-trace.log` (using `CLAUDE_LOG_DIR` env with homedir fallback). Replaced all 6 `console.log/warn('[bridge-patch]...')` calls inside `patchBridgeForwardEvent()` IIFE with `_bridgeTrace()` calls. Also added `this.activeSessions instanceof Map` structural guard to the detection condition to prevent false-positive patching on unrelated EventEmitter instances.

## Tasks Completed

| # | Task | Commit | Files |
|---|------|--------|-------|
| 1 | Add _bridgeTrace helper and wire into patchBridgeForwardEvent | 23a23fc | stubs/frame-fix/frame-fix-wrapper.js |
| 2 | Run full test suite — confirm no regressions | n/a (verification) | - |

## Verification Results

- `grep -n "_bridgeTrace" stubs/frame-fix/frame-fix-wrapper.js` shows function definition + 6 call sites
- `grep -n "console\.(log|warn).*\[bridge-patch\]"` shows ZERO remaining stdout-only calls
- `grep -n "activeSessions instanceof Map"` shows one match on detection condition line
- `frame_fix_wrapper.test.cjs`: 13/13 pass
- Full suite: 500/502 pass — 2 pre-existing failures in `mount_root_bound.test.cjs` (out of scope, see Deferred Issues)

## Deviations from Plan

None — plan executed exactly as written.

## Deferred Issues

**mount_root_bound.test.cjs — 2 pre-existing test failures (out of scope)**
- Found during: Task 2
- Tests: `refuses two-segment paths like /home/user, /var/tmp, /opt/foo` and `symlink that resolves to a shallow path is refused`
- Confirmed pre-existing: failures reproduce on HEAD prior to this plan's commit
- Action: Investigate `stubs/cowork/mount_root_bound.js` vs test expectations in a future plan

## Must-Haves Verified

- [x] `_bridgeTrace(msg)` helper writes to trace log using `CLAUDE_LOG_DIR` with homedir fallback
- [x] All 6 `[bridge-patch]` console.log/warn calls replaced with `_bridgeTrace()`
- [x] Detection condition guards on `this.activeSessions instanceof Map`
- [x] `frame_fix_wrapper.test.cjs` passes (13/13)

## Threat Flags

None — no new network endpoints, auth paths, file access patterns, or schema changes introduced.

## Self-Check: PASSED

- File exists: stubs/frame-fix/frame-fix-wrapper.js — FOUND (modified, committed)
- Commit 23a23fc — FOUND in git log
