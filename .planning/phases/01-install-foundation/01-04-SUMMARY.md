---
phase: 01-install-foundation
plan: 04
subsystem: infra
tags: [macos, launcher, codesign, drift-check, cowork, electron]

# Dependency graph
requires:
  - phase: 01-03
    provides: patched ~/Applications/Claude.app bundle (repacked asar with baked stub marker, ad-hoc re-signed, de-quarantined)
provides:
  - launch-macos.sh — flag-free macOS launcher (zero Linux launch flags) with the D-08 patch-drift warn-then-launch check
  - Verified launchable patched Claude.app on macOS with Cowork feature visible and no Linux-path crashes (Phase 1 launch acceptance: ACCEPT)
affects: [phase-02-first-message, phase-03-parity]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Inverse-flag launcher: model on launch.sh structure but OMIT every Linux flag (--password-store, Wayland/Ozone, GlobalShortcutsPortal, --class) — no shared code (D-04/D-05)"
    - "Detect-and-warn drift check: codesign --verify --deep --strict + stub-marker asar grep; on failure warn loudly then launch anyway, never block (D-08/D-09)"

key-files:
  created:
    - launch-macos.sh
  modified: []

key-decisions:
  - "01-04: launch-macos.sh shares ZERO code with launch.sh (copied style, not a sourced lib) — D-04/D-05"
  - "01-04: D-08 drift check warns-then-launches (codesign --verify + stub-marker grep), never blocks; Squirrel left untouched (D-09)"
  - "01-04: launch acceptance ACCEPT — all 6 Phase 1 criteria confirmed live on macOS; phase-completing gate is GO"

patterns-established:
  - "Pattern 1: Inverse-flag macOS launcher — omit all Linux launch flags, --password-store omission preserves safeStorage Keychain (Pitfall 14)"
  - "Pattern 2: Warn-then-launch patch-drift check — never block on drift, surface re-run install-macos.sh"

requirements-completed: [INST-06]

# Metrics
duration: ~25min
completed: 2026-06-24
---

# Phase 01 Plan 04: launch-macos.sh, drift warning, and launch acceptance Summary

**Flag-free macOS launcher (launch-macos.sh) with a codesign + stub-marker drift check, and a confirmed live launch acceptance (ACCEPT) of the patched Claude.app — Cowork visible, no Linux-path crashes, completing Phase 1's foundation.**

## Performance

- **Duration:** ~25 min
- **Completed:** 2026-06-24
- **Tasks:** 2 (1 autonomous implementation + 1 human-verify checkpoint)
- **Files modified:** 1 (launch-macos.sh, new)

## Accomplishments
- New `launch-macos.sh`: launches `~/Applications/Claude.app` via `open -a` with ZERO Linux launch flags (no --password-store, Wayland/Ozone, GlobalShortcutsPortal, or --class) — INST-06 / Pitfall 14.
- D-08 drift check: `codesign --verify --deep --strict` + stub-marker asar grep; on signature-invalid or missing-stub it warns "re-run ./install-macos.sh" and launches anyway (never blocks), with Squirrel left untouched (D-09).
- Phase 1 launch acceptance human-verify: developer launched the patched bundle and confirmed ALL 6 acceptance criteria — ACCEPT / GO.

## Task Commits

1. **Task 1: launch-macos.sh flag-free launch + D-08 drift warning** — `cacec8b` (feat)
   - Out-of-scope deferral log: `5d1ba5c` (docs — pre-existing index.js working-tree change)
2. **Task 2: CHECKPOINT launch acceptance (human-verify)** — no code commit; verdict ACCEPT recorded in this summary.

**Plan metadata:** this SUMMARY + STATE/ROADMAP tracking commit.

## Files Created/Modified
- `launch-macos.sh` — flag-free macOS launcher with codesign-verify + stub-marker drift check, warn-then-launch, `open -a` invocation. Shares no code with Linux `launch.sh`.

## Launch Acceptance Verdict: ACCEPT (GO)

The developer launched the patched `~/Applications/Claude.app` and confirmed all 6 Phase 1 acceptance criteria:

1. **No "Claude is damaged" / quarantine dialog** — PASS (ROADMAP criterion 1).
2. **Cowork / Local Agent Mode visible in the UI** — PASS, feature gate active (ROADMAP criterion 2).
3. **Closing the window does NOT quit the app** — PASS, window-all-closed guard (from plan 01-02) works (Pitfall 13).
4. **No Linux-path crashes in the launch log** — PASS. No `/proc/self/fd`, no `[disclaimer] passthrough` write, no Wayland/ozone unrecognized-switch warnings. Only cosmetic @formatjs i18n `MISSING_TRANSLATION` noise and an unrelated BLE buddy-handler warning (ROADMAP criterion 3).
5. **Session storage under `~/Library/Application Support/Claude/`** — PASS, files present, not XDG (ROADMAP criterion 4).
6. **launch-macos.sh drift check on the patched bundle** — PASS: "drift check: ad-hoc signature valid" + "drift check: stub marker present in app.asar (patches intact)" — NO drift warning fired (D-08).

**Cowork rails confirmed active in the log:** `[claude-swift-stub] Module loaded` + `Constructor complete`; `[Cowork] IPC handler interception enabled`; `[cowork-startup] all rails engaged`.

## Decisions Made
- launch-macos.sh shares zero code with launch.sh (copied style, not a sourced library) — D-04/D-05.
- D-08 drift check warns-then-launches, never blocks; Squirrel auto-updater left untouched — D-09.
- Launch acceptance ACCEPT — the phase-completing gate is GO.

## Deviations from Plan

None - plan executed exactly as written.

(One out-of-scope discovery was logged, not fixed: a pre-existing un-staged modification to `index.js` was present in the working tree at plan start, unrelated to this plan's single touched file. Logged to `deferred-items.md` in commit `5d1ba5c` per SCOPE BOUNDARY.)

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Phase 1 foundation complete pending the orchestrator's phase-goal verification: the patched bundle launches cleanly on macOS, Cowork is visible, paths route to `~/Library/Application Support/Claude/`, and no Linux-only code path crashes.
- Phase 2 (First Message) builds on this clean launch. Open Phase 2 gates remain: confirm `CLAUDE_CODE_OAUTH_TOKEN` is present in macOS `vm.spawn()` env vars at first send, and that the CLI binary resolves on both Apple Silicon and Intel.

## Self-Check: PASSED
- `launch-macos.sh` exists and is executable — FOUND.
- Commit `cacec8b` (launch-macos.sh) — FOUND.
- Commit `5d1ba5c` (deferred-items log) — FOUND.

---
*Phase: 01-install-foundation*
*Completed: 2026-06-24*
