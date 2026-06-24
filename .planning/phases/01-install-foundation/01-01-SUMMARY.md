---
phase: 01-install-foundation
plan: "01"
subsystem: infra
tags: [macos, electron-fuses, codesign, asar, hardened-runtime, oauth, gate]

# Dependency graph
requires: []
provides:
  - "D-06.1 GO: bundle-patching strategy (fuse-flip + repack + ad-hoc re-sign + de-quarantine) proven to launch ~/Applications/Claude.app under hardened runtime — D-07 electron-binary fallback NOT needed"
  - "PATH-03 session-dir literal resolved: local-agent-mode-sessions (kebab-case, matches Linux dirs.js:105) — unblocks plan 01-02 dirs.js darwin branch"
  - "PROC-02: CLAUDE_CODE_OAUTH_TOKEN PRESENT in macOS vm.spawn() env (index.js:529) — Phase 2 auth de-risked, same token path as Linux"
  - "@electron/fuses ^2.1.2 pinned; enum surface confirmed (V1=1, EnableEmbeddedAsarIntegrityValidation=4, OnlyLoadAppFromAsar=5)"
  - "enable-cowork.py confirmed MATCHES/PATCHES on macOS build (gate fn qEr()) — keep step in macOS install pipeline (plan 01-03)"
affects: [01-02, 01-03, phase-2-auth]

# Tech tracking
tech-stack:
  added: ["@electron/fuses ^2.1.2 (devDependency)"]
  patterns:
    - "Validation-first hard gate: throwaway probe + recorded findings BEFORE any install pipeline or stub code is committed"
    - "Empirical asar reads via gitignored macos-app-extracted/ tree, never writing to official /Applications/Claude.app (D-01)"
    - "Auth-invariant inspection: env-var KEY structure read, token VALUE never printed"

key-files:
  created:
    - scripts/macos-gate/gate-fuse-launch.js (throwaway probe — flip/repack/hash/re-sign/de-quarantine/launch + 3 asar reads)
    - scripts/macos-gate/README-FINDINGS.md (recorded gate constants — gitignored)
  modified:
    - CLAUDE.md (Phase 1 empirical-findings block + auth-flow OAuth-presence note)
    - package.json (@electron/fuses ^2.1.2 devDependency)
    - .gitignore (macos-app-extracted/, scripts/macos-gate/)

key-decisions:
  - "D-06.1 GO: bundle-patching strategy is VIABLE; the D-07 separately-installed electron-binary fallback is not needed"
  - "macOS dirs.js darwin branch keeps the literal local-agent-mode-sessions (no change vs Linux)"
  - "Keep enable-cowork.py in the macOS install pipeline — it patches (not a no-op) on the current build"

patterns-established:
  - "Hard validation gate before pipeline build: prove binary blockers empirically, record constants, then build"
  - "Throwaway probe scripts live under a gitignored scripts/macos-gate/ dir; only the findings migrate into CLAUDE.md"

requirements-completed: [INST-01, PATH-03]

# Metrics
duration: ~2min (continuation/finalization only; tasks 1-3 in prior session)
completed: 2026-06-24
---

# Phase 01 Plan 01: Empirical-Unknowns Gate Summary

**Proved the macOS bundle-patching strategy launches cleanly under the hardened runtime (D-06.1 GO) and resolved four downstream constants — session-dir literal, OAuth-token presence, fuse enum surface, and enable-cowork.py patch behavior — migrating them into CLAUDE.md.**

## Performance

- **Duration:** ~2 min (this continuation finalized Task 4 + plan close-out; Tasks 1-3 executed in a prior session)
- **Started (continuation):** 2026-06-24T07:43:55Z
- **Completed:** 2026-06-24T07:45:40Z
- **Tasks:** 4 (3 prior + 1 checkpoint finalized here)
- **Files modified (this plan):** 5

## Accomplishments

- **GO verdict on the launch gate (D-06.1):** the human confirmed a fuse-flipped + repacked + ad-hoc re-signed + de-quarantined `~/Applications/Claude.app` opens cleanly under the hardened runtime via both `open -a` AND Spotlight/Dock — no "Claude is damaged" dialog, no immediate crash. The bundle-patching strategy is viable; the D-07 electron-binary fallback is not needed.
- **PATH-03 resolved:** the macOS asar constructs the on-disk session dir as `local-agent-mode-sessions` (kebab-case), matching the existing Linux `dirs.js:105` constant. The PascalCase `LocalAgentModeSessions` is the IPC namespace, not a path; `claude-code-sessions` is a separate scheduled-tasks tree.
- **PROC-02 de-risked:** `CLAUDE_CODE_OAUTH_TOKEN` is PRESENT in the macOS `vm.spawn()` env (key at `index.js:529`, manager class at `index.js:3048`), co-located with `USE_LOCAL_OAUTH`/`USE_STAGING_OAUTH` — same token path as Linux. Token value never read or printed.
- **@electron/fuses ^2.1.2 confirmed** (not the stale ^1.8.0): `FuseVersion.V1=1`, `FuseV1Options.EnableEmbeddedAsarIntegrityValidation=4`, `OnlyLoadAppFromAsar=5`.
- **enable-cowork.py MATCHES/PATCHES** on the current macOS build (gate fn minified to `qEr()`; regex fallback matched; `getHostPlatform()` rewritten to `"darwin-x64"`) — keep the step in the macOS pipeline and re-verify the matched fn name on each Desktop update.
- All four findings migrated into CLAUDE.md surgically (auth-flow OAuth note + a "Phase 1 empirical findings (macOS gate)" block) with no OAuth token value anywhere.

## Task Commits

Each task was committed atomically:

1. **Task 1: Add @electron/fuses + confirm enum surface** - `20f733f` (chore)
2. **Task 2: flip→repack→hash→re-sign→de-quarantine probe** - `82102e1` (chore, +`4a505bd` gitignore/findings context)
3. **Task 3: Three empirical asar reads** - `4a505bd` (docs)
4. **Task 4: GO/NO-GO finding migration into CLAUDE.md** - `5e02991` (docs)

**Plan metadata:** committed separately (docs: complete plan)

## Files Created/Modified

- `scripts/macos-gate/gate-fuse-launch.js` - Throwaway probe: ditto-copy, flipFuses (both disabled), no-op asar repack, PlistBuddy hash write, ad-hoc codesign, xattr de-quarantine, launch + 3 empirical asar reads (created in prior tasks; gitignored)
- `scripts/macos-gate/README-FINDINGS.md` - Recorded gate constants for tasks 1-3 (gitignored — findings persist via CLAUDE.md)
- `CLAUDE.md` - Added "Phase 1 empirical findings (macOS gate)" block (GO decision, session-dir literal, fuse enums, enable-cowork outcome) + auth-flow PROC-02 OAuth-presence note
- `package.json` - @electron/fuses ^2.1.2 devDependency
- `.gitignore` - macos-app-extracted/, scripts/macos-gate/

## Decisions Made

- **D-06.1 = GO** (recorded in CLAUDE.md): patched bundle launches under hardened runtime; bundle-patching is viable, D-07 fallback dropped.
- macOS `dirs.js` darwin branch keeps `local-agent-mode-sessions` — no literal change vs Linux.
- Keep `enable-cowork.py` in the macOS install pipeline (it patches, not a no-op).

## Deviations from Plan

None - plan executed as written. Task 4 was a human-verify checkpoint; the human returned a GO verdict and the executor migrated the recorded findings into CLAUDE.md per the plan's action block.

## Issues Encountered

**Linux regression suite on a macOS host: 455 pass / 6 fail (host-platform artifact, not a regression).**
`node --test tests/node/current-path/*.test.cjs` reports 6 failures in `security_hardening.test.cjs`. These tests hardcode Linux allowlist roots and path literals (`/home/user`, `/var/tmp`, `/opt/foo`) and cannot pass on a darwin host. This is a known, pre-existing host artifact — already logged in `.planning/phases/01-install-foundation/deferred-items.md` during Task 1. Proof it is not caused by this plan: the only code change across Tasks 1-3 was adding the `@electron/fuses` devDependency, which no test imports (`grep -rl "@electron/fuses" tests/` → none). The suite is green on a Linux host (its design environment). Plan 01-02 will revisit these tests to inject `{ platform, homeDir }` so they exercise the correct platform's roots on either host. The plan's "suite exits 0" criterion assumed a Linux host; on this darwin gate host the 6 failures are expected red and out of scope (SCOPE BOUNDARY — pre-existing, not caused by this task).

## User Setup Required

None - no external service configuration. The macOS gate requires a real macOS host with `/Applications/Claude.app` installed (developer already satisfied this for the Task 4 checkpoint).

## Next Phase Readiness

- **Plan 01-02 (dirs.js darwin branch):** unblocked — session-dir literal is `local-agent-mode-sessions`. Also revisit the 6 host-dependent security tests with platform/homeDir injection.
- **Plan 01-03 (install pipeline):** unblocked — bundle-patching GO; keep `enable-cowork.py`; reuse the flip/repack/hash/re-sign/de-quarantine sequence validated here.
- **Phase 2 (auth):** de-risked — `CLAUDE_CODE_OAUTH_TOKEN` flows through the macOS `vm.spawn()` env exactly as on Linux; no `ANTHROPIC_AUTH_TOKEN` injection needed.
- The throwaway `scripts/macos-gate/` probe can be deleted once 01-03 lands the production pipeline; the findings already live in CLAUDE.md.

## Self-Check: PASSED

Created/modified files verified on disk:
- FOUND: scripts/macos-gate/README-FINDINGS.md
- FOUND: scripts/macos-gate/gate-fuse-launch.js
- FOUND: CLAUDE.md (Phase 1 findings block + auth-flow PROC-02 note)
- FOUND: package.json (@electron/fuses ^2.1.2)
- FOUND: .gitignore (macos-app-extracted/, scripts/macos-gate/)

Commits verified in git log:
- FOUND: 20f733f (Task 1), 82102e1 (Task 2), 4a505bd (Task 3), 5e02991 (Task 4)

---
*Phase: 01-install-foundation*
*Completed: 2026-06-24*
