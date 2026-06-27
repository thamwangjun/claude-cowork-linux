---
status: complete
phase: 02-first-message
source: 02-01-SUMMARY.md
started: 2026-06-27T00:00:00Z
updated: 2026-06-27T00:00:00Z
---

## Current Test

[testing complete]

## Tests

### 1. CLI Binary Resolved on macOS
expected: Launch the app on macOS. Check the trace log: `grep "Resolved Claude binary" ~/.local/state/claude-cowork/logs/claude-swift-trace.log`. Should show a macOS candidate path (e.g. /opt/homebrew/bin/claude, /usr/local/bin/claude, ~/.local/bin/claude) OR 'claude' as a PATH fallback — no ENOENT error for the resolved path.
result: pass

### 2. Bridge forwardEvent Patched
expected: Launch via `./launch-macos.sh 2>&1 | grep bridge-patch`. Should print `[bridge-patch] forwardEvent patched on sessions-bridge instance` on startup — confirming the bridge patch fired.
result: issue
reported: "bridge-patch log is unobservable — output goes to stdout which is discarded when launched via open -a; trace log is empty; even launching the Electron binary directly shows nothing"
severity: minor

### 3. First Message Response Visible
expected: Send a short message (e.g. "say hello") in a Cowork session. A text response appears in the UI — not a spinner that never resolves or a blank response.
result: issue
reported: "text response visible (pass), but tool invocation fails — asking 'what is your pwd' causes bash script tool invocation to fail (also noted in earlier UATs)"
severity: major

### 4. No 401 Auth Errors
expected: After sending a message, check the log output. No `401` or `OAuth authentication is currently not supported` error appears in stdout.
result: pass

### 5. Auth URL Opens System Browser (if triggered)
expected: If OAuth is needed (first launch or expired token), the system browser opens automatically to the auth page. No `xdg-open` error appears in the terminal on macOS.
result: skipped
reason: session already authenticated, OAuth not triggered

## Summary

total: 5
passed: 2
issues: 2
pending: 0
skipped: 1
blocked: 0

## Gaps

- truth: "bridge-patch log line is visible after launch confirms forwardEvent was patched"
  status: failed
  reason: "User reported: bridge-patch log is unobservable — output goes to stdout which is discarded when launched via open -a; trace log is empty"
  severity: minor
  test: 2
  artifacts: []
  missing: []

- truth: "Tool invocations (e.g. bash) succeed when used in a Cowork session"
  status: failed
  reason: "User reported: asking 'what is your pwd' causes bash script tool invocation to fail; also noted in earlier UATs"
  severity: major
  test: 3
  artifacts: []
  missing: []
