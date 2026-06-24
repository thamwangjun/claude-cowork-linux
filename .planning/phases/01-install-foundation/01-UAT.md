---
status: complete
phase: 01-install-foundation
source: [01-01-SUMMARY.md, 01-02-SUMMARY.md, 01-03-SUMMARY.md, 01-04-SUMMARY.md]
started: 2026-06-24T10:42:28Z
updated: 2026-06-24T11:05:00Z
---

## Current Test

[testing complete]

## Tests

### 1. Cold Start Smoke Test (fresh install + first launch)
expected: ./install-macos.sh completes all stages with no error (copy, fuse-flip, extract, bake, 2-cat patch, enable-cowork PATCHES, repack, hash, re-sign verify exit 0 + identifier unchanged, quarantine strip); ./launch-macos.sh boots the patched bundle with no immediate crash.
result: pass

### 2. Gatekeeper Acceptance
expected: Launching the patched ~/Applications/Claude.app shows NO "Claude is damaged" / quarantine / unidentified-developer dialog. Opens cleanly via BOTH `open -a` (launch-macos.sh) AND Spotlight/Dock.
result: pass

### 3. Cowork / Local Agent Mode Visible
expected: After launch + login, Cowork (Local Agent Mode) is visible in the UI — feature gate active. Log shows `[cowork-startup] all rails engaged` and `[Cowork] IPC handler interception enabled`.
result: pass

### 4. No Linux-Path Crash / ENOENT on Launch (CR-01 re-verify, post-fix)
expected: The launch log has NO ENOENT for en-US.json / icons / resourcesPath, NO `/proc/self/fd` error, NO `[disclaimer] passthrough` write, and NO Wayland/ozone unrecognized-switch warnings. (This is the key re-check: the prior 01-04 ACCEPT predated the CR-01 fix in commit 7272f80 that gates the top-of-file resourcesPath rewrite to Linux only. Only cosmetic @formatjs MISSING_TRANSLATION noise is acceptable.)
result: pass
note: "Out-of-scope (not a gap): a BuddyBleTransport_reportState IPC handler-not-registered error appears in the log — the claude.buddy Bluetooth-peripheral feature is unstubbed and unrelated to the install/launch foundation. Already recorded as a known cosmetic warning in 01-04-SUMMARY. No ENOENT / resourcesPath / /proc/self/fd / Wayland errors present."

### 5. Window-All-Closed Does Not Quit
expected: Closing the main window does NOT quit the app (it stays alive in the background, macOS-native behavior). The Linux window-all-closed→gracefulQuit compensation is correctly skipped on darwin.
result: pass

### 6. Session Storage Under macOS App Support
expected: After starting a Cowork session, session files are created under `~/Library/Application Support/Claude/local-agent-mode-sessions/` (NOT under `~/.config` / XDG).
result: pass
note: "Confirmed: starting a new Cowork session created a per-session folder under ~/Library/Application Support/Claude/local-agent-mode-sessions/. Initial empty-ls was a shell single-quote tilde-expansion artifact, not a real miss."

### 7. Drift Check Reports Intact
expected: Running `./launch-macos.sh` on the freshly-patched bundle prints "drift check: ad-hoc signature valid" + "drift check: stub marker present in app.asar (patches intact)" — NO drift warning fires (D-08).
result: pass

### 8. Installer Fails Loudly on Cowork-Gate Drift (CR-02)
expected: If the minified cowork-gate function name drifts so enable-cowork.py's regex no longer matches, install-macos.sh `die`s (exits non-zero, except rc=2 for already-applied) rather than warn-and-continue + seal+sign a bundle with Cowork silently off.
result: pass
note: "Verified the unit install-macos.sh:311 hinges on — enable-cowork.py returns rc=1 on a drifted (pattern-absent) index.js and rc=2 on an already-patched file. install-macos.sh dies on any rc not in {0,2}, so a drifted future build halts before sealing a Cowork-off bundle."

## Summary

total: 8
passed: 8
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

[none yet]
