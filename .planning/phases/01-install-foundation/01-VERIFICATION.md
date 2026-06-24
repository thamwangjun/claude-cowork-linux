---
phase: 01-install-foundation
verified: 2026-06-24T17:05:00Z
status: gaps_found
score: 3/5 must-haves verified
overrides_applied: 0
gaps:
  - truth: "No crash or ENOENT error occurs on launch from Linux-only code paths (criterion 3)"
    status: failed
    reason: >-
      The top-of-file IIFE in frame-fix-wrapper.js (lines 1-19) runs
      UNCONDITIONALLY — it is NOT gated by shouldRunLinuxCompensations /
      REAL_PLATFORM like the sibling disclaimer block at line 603. On the actual
      macOS host it rewrites process.resourcesPath to a non-existent Linux XDG
      path (~/.config/Claude/cowork-resources). Verified live: the patched
      ~/Applications/Claude.app/Contents/Helpers/disclaimer is owned by uid=501
      (user thamw), not uid 0, so _haveSystemDisclaimer evaluates false and the
      rewrite FIRES. Every downstream consumer of process.resourcesPath (locale
      en-US.json, icons, the disclaimer block's own path.dirname) then points at
      a directory that does not exist on macOS — the exact ENOENT/Linux-path
      hazard criterion 3 forbids. This contradicts the 01-04 launch ACCEPT at the
      code level (the live run either predated this block, used a stale bundle,
      or the ENOENT was non-fatal/unobserved).
    artifacts:
      - path: "stubs/frame-fix/frame-fix-wrapper.js"
        issue: >-
          Lines 1-19: unguarded IIFE rewrites process.resourcesPath to an XDG
          path with no REAL_PLATFORM check; line 11 hard-codes
          XDG_CONFIG_HOME/.config (Linux-only assumption running on macOS).
    missing:
      - >-
        Hoist `const REAL_PLATFORM = process.platform;` to line 1 and wrap the
        entire IIFE body in `if (REAL_PLATFORM === 'linux') { ... }`, mirroring
        the line-603 / line-1226 guard idiom (per CR-01 fix in 01-REVIEW.md).
      - >-
        Add a frame_fix_wrapper.test.cjs assertion that process.resourcesPath is
        NOT rewritten when REAL_PLATFORM is darwin — existing darwin tests only
        cover shouldRunLinuxCompensations(), which is exactly why this slipped.
  - truth: "The asar path aliases that translate macOS paths to XDG paths are inactive on darwin (criterion 5)"
    status: partial
    reason: >-
      asar_adapter.js IS correctly inert on darwin (buildDefaultFilesystemPathAliases
      returns [] on darwin — verified in code and test). HOWEVER criterion 5's
      INTENT — that macOS path resolution is left native and never rewritten to a
      non-existent XDG path — is defeated by the SAME CR-01 IIFE in
      frame-fix-wrapper.js, which rewrites process.resourcesPath (a path
      resolution) to an XDG path on darwin. The aliasing seam is clean; an
      adjacent unguarded rewrite re-introduces the XDG-substitution failure the
      criterion exists to prevent. Marked partial: the named artifact passes, the
      criterion's outcome does not hold on macOS.
    artifacts:
      - path: "stubs/cowork/asar_adapter.js"
        issue: "Clean — darwin alias list is [] (no gap here)."
      - path: "stubs/frame-fix/frame-fix-wrapper.js"
        issue: >-
          Lines 1-19 rewrite process.resourcesPath to an XDG path on darwin,
          re-introducing the macOS→XDG substitution criterion 5 forbids.
    missing:
      - "Same fix as criterion 3: gate the top IIFE behind REAL_PLATFORM === 'linux'."
human_verification:
  - test: >-
      After applying the CR-01 fix, run install-macos.sh end-to-end and launch
      via launch-macos.sh AND Spotlight/Dock. Open the launch log.
    expected: >-
      App opens with no 'Claude is damaged'/quarantine dialog (criterion 1);
      Cowork/Local Agent Mode visible in the UI (criterion 2); no ENOENT for
      en-US.json / icons / resourcesPath, no /proc/self/fd error, no Wayland
      unrecognized-switch warning (criterion 3); session storage present under
      ~/Library/Application Support/Claude/ (criterion 4).
    why_human: >-
      Gatekeeper acceptance, UI feature-gate visibility, and absence of runtime
      ENOENT on a real launch are inherently runtime/visual and cannot be
      grepped. A prior ACCEPT exists but predates / did not catch the CR-01
      resourcesPath rewrite now present in the tree.
  - test: >-
      Simulate a Claude Desktop update where the minified cowork-gate function
      name drifts so enable-cowork.py's regex no longer matches, then run
      install-macos.sh.
    expected: >-
      The installer should FAIL LOUDLY (die) rather than warn-and-continue and
      seal a signed bundle whose Cowork gate was never patched (CR-02).
    why_human: >-
      Requires inducing a gate-function drift; the current code path
      (install-macos.sh:272-273) logs a warning and proceeds, which would ship a
      signed app with Cowork silently broken on a future update.
---

# Phase 1: Install Foundation Verification Report

**Phase Goal:** macOS Claude Desktop launches with our JS stub loaded, session storage routed to the correct macOS paths, and no Linux-specific code paths crashing on launch.
**Verified:** 2026-06-24T17:05:00Z
**Status:** gaps_found
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | install-macos.sh produces a patched Claude.app Gatekeeper accepts (no "damaged", no quarantine) | ? UNCERTAIN (human) | Pipeline verified in code: ditto-copy (never writes /Applications), flipFuses, PlistBuddy ElectronAsarIntegrity hash, `codesign --force --deep --sign -`, `xattr -dr com.apple.quarantine` all present (install-macos.sh:141,174,328,312,315). 01-04 SUMMARY records live ACCEPT. Runtime Gatekeeper outcome is human-observable. |
| 2 | Claude Desktop opens and Cowork feature is visible (feature gate active) | ? UNCERTAIN (human) | enable-cowork.py invoked live (install-macos.sh:270); 01-04 SUMMARY records "Cowork visible" + `[cowork-startup] all rails engaged`. CR-02 risk: a future gate-name drift would be swallowed (warn-and-continue), shipping a signed bundle with Cowork silently off — not a current-build failure but a latent correctness hole. |
| 3 | No crash/ENOENT from Linux-only code paths on launch (disclaimer write, /proc/self/fd, Wayland flags) | ✗ FAILED | frame-fix-wrapper.js:1-19 top IIFE is UNGUARDED and rewrites process.resourcesPath to `~/.config/Claude/cowork-resources` on darwin. Verified live: patched disclaimer uid=501≠0 ⇒ rewrite fires ⇒ downstream ENOENT hazard. /proc/self/fd IS guarded (sessions_api.js:169); launch-macos.sh has zero Linux flags. The resourcesPath rewrite is the gap. |
| 4 | Session storage created under ~/Library/Application Support/Claude/ (not XDG) | ✓ VERIFIED | dirs.js:115-117 darwin branch → `~/Library/Application Support/Claude`; claudeSessionsBase cascades (dirs.js:143). Test dirs.test.cjs:49-60 asserts it. 01-04 ACCEPT confirms files present, not XDG. |
| 5 | asar path aliases that translate macOS→XDG are inactive on darwin | ✗ FAILED (partial) | asar_adapter.js:27-31 returns [] on darwin (verified, test asar_adapter.test.cjs:694-699). BUT the criterion's intent (no macOS→XDG path substitution) is defeated by the same CR-01 IIFE rewriting resourcesPath to an XDG path on darwin. Named artifact clean; criterion outcome not held. |

**Score:** 3/5 truths verified (criterion 4 VERIFIED in code+test+live; criteria 1,2 human-pending but code-supported and counted as not-failed/uncertain; criteria 3,5 FAILED by CR-01).

> Counting note: criteria 1 and 2 are inherently runtime/human and code-supported, routed to human verification rather than counted as failures. Criteria 3 and 5 are code-verifiable FAILURES. Criterion 4 is fully verified. The 3/5 reflects the two hard code failures.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| install-macos.sh | Full bundle-patching pipeline | ✓ VERIFIED | Executable, `bash -n` clean, set -euo pipefail, ditto/flipFuses/asar/PlistBuddy/codesign/xattr all present, /Applications never written (D-01). |
| launch-macos.sh | Flag-free launcher + D-08 drift warn | ✓ VERIFIED | Executable, zero forbidden Linux flags (grep empty), `open -a` (D-02), codesign-verify + stub-marker drift check warn-then-launch. |
| stubs/cowork/dirs.js | darwin config root under App Support | ✓ VERIFIED | Lines 115-117 darwin branch; test asserts `/Users/test/Library/Application Support/Claude`. |
| stubs/cowork/asar_adapter.js | Empty aliases on darwin | ✓ VERIFIED | Lines 27-31 return [] on darwin; test asserts deepEqual []. |
| stubs/cowork/sessions_api.js | /proc/self/fd guarded on non-linux | ✓ VERIFIED | Lines 158-179 REAL_PLATFORM guard returns null before FD read; test asserts no /proc touch on darwin. |
| stubs/frame-fix/frame-fix-wrapper.js | All Linux-compensation paths gated on darwin | ✗ STUB/INCOMPLETE | Blocks at 560/603/961 + line-1226 are gated, BUT top IIFE (1-19) rewriting process.resourcesPath is UNGUARDED — the gap. |
| package.json | @electron/fuses pinned ^2.1.2 | ✓ VERIFIED | devDependencies['@electron/fuses'] = ^2.1.2. |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Linux suite stays green (no regression) | `node --test tests/node/current-path/*.test.cjs` | 469 pass, 0 fail, 55 suites | ✓ PASS |
| install-macos.sh syntax | `bash -n install-macos.sh` | no errors | ✓ PASS |
| launch-macos.sh syntax | `bash -n launch-macos.sh` | no errors | ✓ PASS |
| launch-macos.sh has no Linux flags | grep -E for --password-store/ozone/wayland/class/GlobalShortcutsPortal | no match | ✓ PASS |
| @electron/fuses pinned ^2.1.2 | node -e read package.json | ^2.1.2 | ✓ PASS |
| Patched disclaimer uid (triggers CR-01 rewrite) | `stat -f %u ~/Applications/Claude.app/Contents/Helpers/disclaimer` | uid=501 (≠0) | ✗ FAIL — confirms resourcesPath rewrite fires on darwin |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| INST-01 | 01-01, 01-03 | Disable both fuses | ✓ SATISFIED | install-macos.sh flipFuses (174); fuses ^2.1.2. |
| INST-02 | 01-03 | Repack with only entry-point + stub patches (skip titlebar/resource-path) | ⚠ PARTIAL | Patch categories correct (install-macos.sh:281-288 SKIP comments), BUT CR-01 IIFE re-introduces the resource-path rewrite INST-02 deliberately skips. |
| INST-03 | 01-03 | Update ElectronAsarIntegrity hash | ✓ SATISFIED | PlistBuddy keypath at install-macos.sh:328-329. |
| INST-04 | 01-03 | Ad-hoc re-sign | ✓ SATISFIED | `codesign --force --deep --sign -` (install-macos.sh:312); identifier-preservation check present. |
| INST-05 | 01-03 | Strip com.apple.quarantine | ✓ SATISFIED | `xattr -dr` (install-macos.sh:315). |
| INST-06 | 01-04 | Launch with no Linux flags | ✓ SATISFIED | launch-macos.sh: grep for forbidden flags empty. |
| PATH-01 | 01-02 | dirs.js darwin config root | ✓ SATISFIED | dirs.js:115-117 + test. |
| PATH-02 | 01-02 | asar_adapter aliases off on darwin | ✓ SATISFIED (artifact) | asar_adapter.js:27-31 returns []; test asserts. (See criterion-5 caveat re: CR-01.) |
| PATH-03 | 01-01, 01-02 | Empirical session-dir literal | ✓ SATISFIED | `local-agent-mode-sessions` confirmed by 01-01 grep, used dirs.js:119, recorded in CLAUDE.md. |
| PLAT-01 | 01-02 | frame-fix Linux compensations gated | ✗ BLOCKED | Disclaimer/TMPDIR/window-all-closed blocks gated, but the top IIFE resourcesPath rewrite is NOT — PLAT-01's "guard disclaimer binary creation" is incompletely met. |
| PLAT-04 | 01-02 | sessions_api /proc/self/fd guarded | ✓ SATISFIED | sessions_api.js:158-179 + test. |

All 11 declared requirement IDs are accounted for. No orphaned requirements (REQUIREMENTS.md maps exactly INST-01..06, PATH-01..03, PLAT-01, PLAT-04 to Phase 1). PROC-* and PLAT-02/03, FEAT-* are mapped to Phases 2/3 — correctly out of scope.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| stubs/frame-fix/frame-fix-wrapper.js | 1-19 | Unguarded Linux XDG resourcesPath rewrite on darwin | 🛑 BLOCKER | Breaks criterion 3 & 5; ENOENT hazard for locale/icons/resourcesPath on macOS. |
| install-macos.sh | 272-273 | Swallowed enable-cowork.py failure (warn-and-continue, then seal+sign) | ⚠ WARNING | Future gate-name drift ships a signed bundle with Cowork silently off (CR-02). Current build's gate confirmed patched live. |
| stubs/cowork/sessions_api.js | 104-127 | Auth token in curl argv (ps-visible) | ⚠ WARNING | Pre-existing Linux behavior (WR-01); not a Phase 1 macOS-goal blocker but contradicts module's own hardening intent. |

### Human Verification Required

See frontmatter `human_verification`. Two items: (1) post-fix end-to-end launch acceptance on real macOS (criteria 1-4 runtime confirmation after CR-01 fix); (2) induced gate-drift test for CR-02 robustness.

### Gaps Summary

The platform-branching work in the four stub files (dirs.js, asar_adapter.js, sessions_api.js) and both bash pipelines (install-macos.sh, launch-macos.sh) is clean, well-tested, and the Linux suite stays green (469/469). Session storage routing to `~/Library/Application Support/Claude` (criterion 4) is fully verified in code, test, and the live ACCEPT.

The blocking gap is a SINGLE root cause: the top-of-file IIFE in frame-fix-wrapper.js (lines 1-19) was never darwin-gated. Its sibling disclaimer block at line 603 WAS gated during plan 01-02, but this earlier block sharing the identical Pitfall-5 hazard was missed. On the real macOS host (verified: patched disclaimer uid=501≠0), it rewrites process.resourcesPath to a non-existent Linux XDG path, which is exactly the Linux-only-code-path crash/ENOENT that criterion 3 forbids and the XDG substitution criterion 5 / INST-02 exist to prevent. This single fix closes both failed criteria (3 and 5) and completes PLAT-01 / INST-02.

The live ACCEPT in 01-04 is empirical counter-evidence but cannot override a code-verified, host-confirmed contradiction: the code in the tree right now fires the rewrite. The phase MUST HALT for this one-line-guard fix (CR-01) before advancing. CR-02 (swallowed cowork-gate failure) is a WARNING — route to human decision for the update-resilience scenario.

---

_Verified: 2026-06-24T17:05:00Z_
_Verifier: Claude (gsd-verifier)_
