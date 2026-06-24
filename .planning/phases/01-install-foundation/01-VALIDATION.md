---
phase: 01
slug: install-foundation
status: validated
nyquist_compliant: partial
wave_0_complete: true
created: 2026-06-24
---

# Phase 01 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Reconstructed retroactively from PLAN/SUMMARY/VERIFICATION artifacts (State B).

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `node:test` (built-in Node test runner) + `assert/strict` + `vm` |
| **Config file** | none — tests run directly via `node --test` |
| **Quick run command** | `node --test tests/node/current-path/<file>.test.cjs` |
| **Full suite command** | `node --test tests/node/current-path/*.test.cjs` |
| **Estimated runtime** | ~5 seconds (473 tests) |

---

## Sampling Rate

- **After every task commit:** Run the affected `node --test tests/node/current-path/<file>.test.cjs`
- **After every plan wave:** Run the full suite `node --test tests/node/current-path/*.test.cjs`
- **Before `/gsd-verify-work`:** Full suite must be green (currently 473/473)
- **Max feedback latency:** ~5 seconds

> Cross-platform note: the full suite is a reliable gate on BOTH darwin and linux
> (every platform-dependent assertion injects `platform`/`homeDir` rather than
> reading the live host), so Phase 1's macOS branches get honest signal on either host.

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------------|-----------|-------------------|-------------|--------|
| PATH-01 | 02 | 1 | dirs.js routes config root to `~/Library/Application Support/Claude` on darwin | macOS storage stays native, never XDG | unit | `node --test tests/node/current-path/dirs.test.cjs` | ✅ `dirs.test.cjs:49` | ✅ green |
| PATH-02 | 02 | 1 | asar_adapter `DEFAULT_FILESYSTEM_PATH_ALIASES` is `[]` on darwin | no macOS→XDG alias can invert (Pitfall 11) | unit | `node --test tests/node/current-path/asar_adapter.test.cjs` | ✅ `asar_adapter.test.cjs:694` | ✅ green |
| PATH-03 | 01,02 | 1 | session-dir literal `local-agent-mode-sessions` (shared darwin/linux) | session paths resolve to the asar-expected tree | unit | `node --test tests/node/current-path/dirs.test.cjs` | ✅ `dirs.test.cjs:60` | ✅ green |
| PLAT-04 | 02 | 1 | sessions_api `readAuthTokenFromFileDescriptor` early-returns null on non-linux before touching `/proc/self/fd` | no procfs ENOENT on macOS; Linux FD read preserved | unit | `node --test tests/node/current-path/sessions_api.test.cjs` | ✅ `sessions_api.test.cjs:271,283` | ✅ green |
| PLAT-01 (gates) | 02 | 1 | `shouldRunLinuxCompensations` gates the four Linux blocks; disclaimer + window-all-closed skipped on darwin | no disclaimer write into signed bundle; no quit-on-close (Pitfall 5/13) | unit | `node --test tests/node/current-path/frame_fix_wrapper.test.cjs` | ✅ `frame_fix_wrapper.test.cjs:70,81,95` | ✅ green |
| PLAT-01 / CR-01 | 02 | 1 | top-of-file IIFE must NOT rewrite `process.resourcesPath` on darwin (only on linux) | no ENOENT for locale/icons/resourcesPath on macOS | unit | `node --test tests/node/current-path/frame_fix_wrapper.test.cjs` | ✅ `frame_fix_wrapper.test.cjs` (4 new cases) | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

Existing `node:test` infrastructure (29 test files under `tests/node/current-path/`)
covers all automatable Phase 1 requirements. The single missing test (CR-01 darwin
`resourcesPath` regression guard) was added during this validation pass — see audit below.

---

## Manual-Only Verifications

The macOS bundle-patching and launch pipeline (INST-01..06) is implemented in bash
(`install-macos.sh`, `launch-macos.sh`) and gated by runtime Gatekeeper / hardened-runtime
acceptance, which cannot be exercised by the Node unit suite. These are verified
structurally (`bash -n`, post-condition `grep` asserts, identifier-preservation checks)
and require a real macOS host for runtime confirmation.

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Patched `~/Applications/Claude.app` is Gatekeeper-accepted (no "damaged"/quarantine) | INST-01..05 | Runtime Gatekeeper + hardened-runtime acceptance is OS-level, not greppable | Run `install-macos.sh` end-to-end, then launch via `launch-macos.sh` AND Spotlight/Dock; expect no "Claude is damaged" dialog |
| Cowork / Local Agent Mode visible in UI (feature gate active) | INST-02 (enable-cowork.py) | UI feature-gate visibility is visual/runtime | Launch patched bundle; confirm Cowork visible + `[cowork-startup] all rails engaged` in log |
| No Linux-path crash/ENOENT on launch (resourcesPath, /proc/self/fd, Wayland flags) | PLAT-01, INST-02 | Absence of runtime ENOENT on a real launch is runtime-observable | Open launch log; confirm no ENOENT for en-US.json/icons, no `/proc/self/fd` error, no Wayland unrecognized-switch warning |
| Session storage created under `~/Library/Application Support/Claude/` (not XDG) | PATH-01 | Runtime path materialization on a real macOS host | After a session, confirm files present under App Support, not `~/.config` |
| Launch uses zero Linux flags | INST-06 | bash launcher; verified by `grep` spot-check, not unit test | `grep -E` `launch-macos.sh` for `--password-store`/ozone/wayland/`--class` — expect empty |
| install-macos.sh fails loudly on cowork-gate drift (CR-02) | INST-02 | Requires inducing a minified gate-fn name drift | Simulate gate-name drift so `enable-cowork.py` regex misses; `install-macos.sh` must `die` (exit ≠ 0,2), not warn-and-seal |

---

## Validation Sign-Off

- [x] All automatable tasks have automated verification (PATH-01/02/03, PLAT-01, PLAT-04, CR-01)
- [x] Sampling continuity: no 3 consecutive automatable tasks without automated verify
- [x] Wave 0 covers all MISSING references (CR-01 regression test added this pass)
- [x] No watch-mode flags
- [x] Feedback latency < 10s (~5s full suite)
- [ ] `nyquist_compliant: true` — set to **partial**: all code-verifiable requirements have automated tests; INST-01..06 (bash pipeline + runtime Gatekeeper) remain manual-only by nature

**Approval:** approved 2026-06-24

---

## Validation Audit 2026-06-24

| Metric | Count |
|--------|-------|
| Gaps found | 1 |
| Resolved | 1 |
| Escalated | 0 |

**Resolved:** PLAT-01 / CR-01 — the top-of-file IIFE in `frame-fix-wrapper.js` rewrites
`process.resourcesPath`; the CR-01 fix (commit `7272f80`) gated it behind
`process.platform === 'linux'` but shipped without a test. The original `gsd-verifier`
explicitly flagged the missing darwin assertion. Added 4 test cases to
`frame_fix_wrapper.test.cjs` via a new `runTopResourcesPathBlock(platform, options)`
harness that slices and runs the IIFE in a `vm` context with an injected fake `process`:
(1) darwin — `resourcesPath` NOT rewritten, `defineProperty`/`statSync` never invoked
(the regression guard); (2) linux — rewrite to `~/.config/Claude/cowork-resources`
DOES fire (proves the darwin assertion is meaningful, not false-green); (3) linux
honors `XDG_CONFIG_HOME`; (4) linux skips rewrite when a root-owned system disclaimer
is present. Full suite: 469 → **473 pass / 0 fail**.

**Manual-only (unchanged):** INST-01..06 bundle-patch/launch + CR-02 gate-drift —
routed to `01-VERIFICATION.md` `human_verification` (runtime Gatekeeper acceptance,
UI feature-gate visibility, induced gate-name drift).
