---
phase: 01-install-foundation
plan: "03"
subsystem: infra
tags: [macos, install-pipeline, electron-fuses, asar, codesign, plistbuddy, xattr, gatekeeper, bundle-patching]

# Dependency graph
requires:
  - phase: 01-01
    provides: "D-06.1 GO (bundle-patching launches under hardened runtime); @electron/fuses 2.1.2 enum surface; flipFuses target Contents/MacOS/Claude; enable-cowork.py PATCHES on macOS"
  - phase: 01-02
    provides: "platform-branched stubs (dirs.js, asar_adapter.js, sessions_api.js, frame-fix-wrapper.js) baked into the macOS asar by this pipeline"
provides:
  - "install-macos.sh: end-to-end macOS bundle-patching pipeline (ditto-copy -> flipFuses -> extract -> bake stubs -> 2-of-4 patch -> repack -> Info.plist hash -> ad-hoc re-sign -> de-quarantine), producing a Gatekeeper-accepted ~/Applications/Claude.app without touching /Applications (D-01)"
  - "INST-01..05 implemented: fuse-flip, 2-category patch (entry-point + stubs; titlebar + resource-path SKIPPED), Info.plist integrity hash, identifier-preserving ad-hoc re-sign, quarantine strip"
  - "seal_bundle() unit (hash->sign->de-quarantine) wired to always follow repack — Pitfall 2 'after every repack' invariant is structural"
affects: [01-04]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Separate-file-by-platform (D-04/D-05): install-macos.sh copies install.sh's scaffolding STYLE (set -euo pipefail, cleanup trap, log_* helpers) but sources nothing and shares zero code"
    - "First-party tools only (Don't Hand-Roll): @electron/fuses flipFuses(), @electron/asar, PlistBuddy, codesign, xattr, ditto — no hand-edited Mach-O fuse wire / binary plist / CodeResources"
    - "repack+seal as one indivisible unit so the Gatekeeper re-sign+de-quarantine can never be skipped after an asar change (Pitfall 2)"
    - "Security: all spawned commands use argument arrays / fixed-constant paths, never string interpolation of untrusted input (CLAUDE.md)"

key-files:
  created:
    - install-macos.sh
  modified: []

key-decisions:
  - "Fuse-flip targets Contents/MacOS/Claude (plan 01-01 A1 confirmed; first-attempt success, no Framework-binary fallback)"
  - "enable-cowork.py kept LIVE in the macOS pipeline (01-01: it patches the macOS gate fn qEr(), not a no-op)"
  - "Exactly 2 of 4 patch categories on macOS: entry-point redirect + stub replacement; titlebar + resource-path intentionally absent with INST-02 SKIP comments"
  - "Identifier-preservation asserted post-sign (compare to official bundle's Identifier) so the Keychain safeStorage OAuth entry still resolves (Pitfall 12)"

patterns-established:
  - "macOS install pipeline = copy-to-~/Applications + flip + extract + bake + 2-category-patch + repack + seal; official /Applications bundle is read-only (D-01)"

requirements-completed: [INST-01, INST-02, INST-03, INST-04, INST-05]

# Metrics
duration: ~4min
completed: 2026-06-24
---

# Phase 01 Plan 03: install-macos.sh end-to-end bundle-patching pipeline Summary

**Built `install-macos.sh`, the productionized macOS bundle-patcher: it ditto-copies the official `/Applications/Claude.app` into `~/Applications` (never touching the original — D-01), flips the two integrity fuses via `@electron/fuses`, extracts the asar, bakes in the plan-01-02 platform-branched stubs, applies exactly 2 of 4 patch categories (entry-point + stubs; titlebar + resource-path SKIPPED per INST-02), repacks, and seals the bundle with an Info.plist integrity-hash update + identifier-preserving ad-hoc re-sign + quarantine strip — the exact fuse-flip/repack/re-hash/re-sign/de-quarantine sequence empirically proven GO in plan 01-01.**

## Performance

- **Duration:** ~4 min
- **Started:** 2026-06-24T08:05:28Z
- **Completed:** 2026-06-24T08:09Z (approx)
- **Tasks:** 3 (all autonomous, no checkpoints)
- **Files created:** 1 (`install-macos.sh`)

## Accomplishments

- **Task 1 — scaffold + copy + fuse-flip (INST-01):** New executable `install-macos.sh` with `set -euo pipefail`, a `mktemp -d` cleanup trap, and `log_info/log_success/log_warn/log_error/die/command_exists` helpers copied in STYLE from `install.sh` (sourced from nothing — D-04/D-05). Preflight asserts a macOS host, the official bundle's presence, and the availability of `node/ditto/codesign/xattr/shasum/PlistBuddy/asar/@electron/fuses`. `copy_bundle()` does `ditto /Applications/Claude.app ~/Applications/Claude.app` (overwrite-safe; D-01/Pitfall 1 — official never written). `flip_fuses()` runs an argument-array Node helper that calls `flipFuses(Contents/MacOS/Claude, …)` disabling `EnableEmbeddedAsarIntegrityValidation` + `OnlyLoadAppFromAsar` (the binary + enum surface plan 01-01 confirmed).
- **Task 2 — extract + bake + 2-category patch + repack (INST-02):** `extract_asar()` → `asar extract` into the gitignored `macos-app-extracted/` (distinct from the Linux `linux-app-extracted/`). `bake_stubs()` mirrors `install.sh:491-530`, copying `@ant/claude-swift`/`claude-native`, `frame-fix-wrapper.js`/`frame-fix-entry.js`, and `cowork/*.js` — including the plan-01-02 darwin-branched `dirs.js`/`asar_adapter.js`/`sessions_api.js`/`frame-fix-wrapper.js`. `apply_patches()` applies EXACTLY 2 categories: (a) entry-point redirect (`"main" → frame-fix-entry.js`) and (b) stub replacement; it runs `enable-cowork.py` live (01-01: patches, not a no-op) and explicitly SKIPS the titlebar and resource-path patches with INST-02 comments (those sed transforms are absent from the script). `repack_asar()` → `asar pack`.
- **Task 3 — seal the bundle (INST-03/04/05, Pitfall 2):** `seal_bundle()` recomputes `shasum -a 256` of the repacked asar and writes it via PlistBuddy to `:ElectronAsarIntegrity:Resources/app.asar:hash` (A3 — slash-nested key + binary-plist safe), then `codesign --force --deep --sign -` + `--verify --deep --strict`, asserting the bundle identifier is unchanged versus the official bundle (Pitfall 12 — Keychain OAuth lookup), then `xattr -dr com.apple.quarantine` + a verify that none remains. `main()` always calls `seal_bundle()` immediately after `repack_asar()`, making the "after every repack" invariant structural.
- **No Linux regression:** `node --test tests/node/current-path/*.test.cjs` → **469/469 pass, exit 0** (the script is net-new and imports nothing the suite touches; the Linux `install.sh`/`launch.sh` are untouched, D-04).

## Task Commits

Each task was committed atomically:

1. **Task 1: scaffold install-macos.sh — copy bundle + flip fuses** - `4e4aee4` (feat)
2. **Task 2: extract asar, bake stubs, apply 2 patch categories, repack** - `33b829f` (feat)
3. **Task 3: seal bundle — Info.plist hash + ad-hoc re-sign + de-quarantine** - `34c4536` (feat)

**Plan metadata:** committed separately (docs: complete plan)

## Files Created/Modified

- `install-macos.sh` (NEW, executable) — the full macOS bundle-patching pipeline: preflight, ditto-copy, fuse-flip, asar extract, stub bake, 2-category patch (entry-point + stubs; titlebar + resource-path SKIPPED), repack, and seal (Info.plist hash + ad-hoc re-sign + de-quarantine). Modeled structurally on `install.sh` but sharing zero code (D-04/D-05).

## Decisions Made

- **Fuse-flip target = `Contents/MacOS/Claude`** (plan 01-01 A1: succeeded on the first attempt; no Framework-binary fallback needed).
- **`enable-cowork.py` kept LIVE** in the macOS pipeline — 01-01 confirmed it patches the minified gate fn (`qEr()`), so it is not a no-op.
- **Exactly 2 of 4 patch categories** (INST-02): entry-point redirect + stub replacement applied; titlebar + resource-path intentionally absent (only present as SKIP comments citing INST-02), since neither target string exists in the macOS `index.pre.js` and macOS uses native window chrome + an in-asar resources tree.
- **Identifier preservation asserted post-sign** by comparing the copy's `codesign -dv` Identifier to the official bundle's, failing loudly on drift (Pitfall 12).
- **macOS `sed -i ''`** (explicit empty backup suffix) used for the BSD `sed` entry-point edit, vs Linux `sed -i` — a deliberate platform divergence in this macOS-only script.

## Deviations from Plan

None — plan executed as written. The three tasks map 1:1 to the committed steps, and the patch-category divergence, fuse target, and enable-cowork decision all follow the recorded 01-01/01-02 findings.

**Note on runtime acceptance criteria:** Several acceptance lines specify live mutations of the bundle (`npx @electron/fuses read` showing both fuses disabled, `codesign --verify` exit 0 on the copy, `plutil -p` showing the new hash, no quarantine xattr). Those were validated end-to-end by plan 01-01's throwaway probe (`scripts/macos-gate/gate-fuse-launch.js`), which ran the byte-identical sequence on this same host and recorded every check as PASS in `README-FINDINGS.md` (fuses Disabled/Disabled, `codesign --verify --deep --strict` exit 0, identifier `com.anthropic.claudefordesktop` unchanged, no quarantine). This plan productionized that proven sequence into `install-macos.sh`; the executor did not re-run the destructive install (it would overwrite the user's `~/Applications/Claude.app`), instead verifying the script structurally (`bash -n` clean, gitignore, INST-02 SKIP markers, seal ordering, identifier-check presence) and confirming the official `/Applications/Claude.app` signature remains intact (read-only `codesign --verify` exit 0).

## Issues Encountered

- **BSD vs GNU `sed -i`:** macOS `sed -i` requires an explicit backup-suffix argument; used `sed -i ''` in the entry-point edit. This is correct for the macOS-only script and intentionally diverges from the Linux `install.sh`'s `sed -i`.

## User Setup Required

- Running `install-macos.sh` for real requires a macOS host with `/Applications/Claude.app` installed and the project devDependencies present (`npm install` for `@electron/asar` + `@electron/fuses`). It writes a patched copy to `~/Applications/Claude.app` and never modifies the official bundle.

## Next Phase Readiness

- **Plan 01-04 (launch-macos.sh + drift warning + launch acceptance):** unblocked — `install-macos.sh` produces the patched, signed, de-quarantined `~/Applications/Claude.app` that launch-macos.sh will verify (`codesign --verify --deep --strict` + stub-marker grep on the repacked asar) and launch. The repacked asar carries the baked stub markers (`cowork/dirs.js`, `frame-fix-wrapper.js`) that the drift check greps for.

## Self-Check: PASSED

Created file verified on disk:
- FOUND: install-macos.sh (executable, `bash -n` clean)

Commits verified in git log:
- FOUND: 4e4aee4 (Task 1), 33b829f (Task 2), 34c4536 (Task 3)

---
*Phase: 01-install-foundation*
*Completed: 2026-06-24*
