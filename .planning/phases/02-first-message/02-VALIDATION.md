---
phase: 2
slug: first-message
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-06-24
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Node.js built-in test runner (`node --test`) |
| **Config file** | none — convention: `tests/node/current-path/*.test.cjs` |
| **Quick run command** | `node --test tests/node/current-path/*.test.cjs` |
| **Full suite command** | `node --test tests/node/current-path/*.test.cjs` |
| **Estimated runtime** | ~3 seconds (473 tests in ~2.6s baseline) |

---

## Sampling Rate

- **After every task commit:** Run `node --test tests/node/current-path/*.test.cjs`
- **After every plan wave:** Run `node --test tests/node/current-path/*.test.cjs`
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** ~5 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 02-01-01 | 01 | 1 | PROC-01 | T-02-01 / PATH hijack | macOS candidates probed before PATH fallback | unit | `node --test tests/node/current-path/claude_swift_mount_path.test.cjs` | ✅ | ⬜ pending |
| 02-01-02 | 01 | 1 | PLAT-03 | T-02-02 / command injection | `execFile('open', [url])` — argument array | unit | `node --test tests/node/current-path/*.test.cjs` | ❌ W0 | ⬜ pending |
| 02-01-03 | 01 | 1 | PLAT-02 | — / N/A | NO_MITM_PROXY = true constant present; comment updated | unit | `node --test tests/node/current-path/frame_fix_wrapper.test.cjs` | ✅ | ⬜ pending |
| 02-01-04 | 01 | 2 | PROC-02, PROC-03 | — / N/A | CLI binary resolved in trace log; visible response in UI; no 401 | manual | See Manual-Only Verifications | — | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/node/current-path/claude_native_platform.test.cjs` — unit tests for `AuthRequest.start()` platform branch (PLAT-03): verify `open` called on darwin, `xdg-open` on linux, using injectable `REAL_PLATFORM` or mock of `global.__coworkRealPlatform`
- [ ] macOS binary candidates unit tests in an existing or new file — verify `resolveClaudeBinaryPath()` returns `/opt/homebrew/bin/claude` when that path exists (mock `fs.existsSync`), returns `/usr/local/bin/claude` as fallback, returns `'claude'` when none exist; both darwin and linux branches must be exercisable via injectable platform

*Existing infrastructure covers frame-fix-wrapper and claude-swift-mount-path. The URL-opener branch and binary candidate branch on darwin are new test territory.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| First message round-trip: CLI binary found, message sent, visible response in UI | PROC-01, PROC-02, PROC-03 | Requires live macOS hardware with Claude Desktop installed and patched | 1. Launch Claude Desktop via Dock after Phase 2 changes applied and asar repacked. 2. Open Cowork. 3. Send a message. 4. Confirm response appears in UI. 5. Check trace log: `grep "Resolved Claude binary" ~/.local/state/claude-cowork/logs/claude-swift-trace.log`. 6. Confirm no 401 in stdout log. |
| `[bridge-patch] forwardEvent patched on sessions-bridge instance` log present | PLAT-02 | Requires live Electron + asar load; bridge patching happens at runtime | In stdout capture: `./launch-macos.sh 2>&1 \| grep bridge-patch` — should show "forwardEvent patched" on startup. |
| Auth URL opens in default browser on macOS | PLAT-03 | Requires live macOS OAuth flow | Trigger OAuth: if not already logged in, observe that the system browser opens the Anthropic login URL (not a xdg-open error). |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
