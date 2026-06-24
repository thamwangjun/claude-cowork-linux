# Phase 1: Install & Foundation - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-24
**Phase:** 1-install-foundation
**Areas discussed:** Patched app location & launch UX, Script structure, Empirical-unknowns gate, Auto-update / re-patch resilience

---

## Patched app location & launch UX

| Option | Description | Selected |
|--------|-------------|----------|
| Copy to ~/Applications | Copy Claude.app to ~/Applications, patch the copy, re-sign. Launch via Finder/Spotlight/Dock. No TCC grant. Official /Applications copy untouched. | ✓ |
| Hidden under claude-cowork dir | Patched bundle under ~/Library/Application Support/claude-cowork/app/, launched only via script. More tool-like, less discoverable. | |
| Patch /Applications in place | Patch official copy directly; requires App Management / Full Disk Access grant. Fragile vs auto-update and TCC. | |

**User's choice:** Copy to ~/Applications
**Notes:** Clean separation; patched app behaves like a normal installed app while the official copy stays as a fallback. Sidesteps App Management TCC entirely (user-writable location).

---

## Script structure (macOS vs unified)

| Option | Description | Selected |
|--------|-------------|----------|
| Separate macOS scripts | New install-macos.sh / launch-macos.sh; Linux scripts untouched. Matches research + requirement naming. | ✓ |
| Unified with platform branch | One install.sh / launch.sh detecting uname. Honors single-codebase ideal but mixes two different bundle workflows; risks Linux path. | |
| Shared helpers, thin wrappers | Extract common steps to a sourced lib. Requires refactoring the working Linux script. | |

**User's choice:** Separate macOS scripts
**Notes:** macOS bundle workflow (fuse-flip, copy, repack, plist hash, codesign, xattr) is fundamentally different from Linux's electron+asar-cache; sharing buys little and endangers the working Linux path. Shared-helper refactor deferred.

---

## Empirical-unknowns gate

| Option | Description | Selected |
|--------|-------------|----------|
| Upfront validation gate | Validate fuse-flip+resign launches and read OAuth token presence in macOS asar before building the full install workflow. | ✓ |
| Proceed, fallback if it breaks | Build documented workflow directly; fall back to separate electron binary if launch fails. Faster start, rework risk. | |

**User's choice:** Upfront validation gate
**Notes:** Two binary blockers (hardened-runtime launch with repacked asar; CLAUDE_CODE_OAUTH_TOKEN in spawn env) must be proven before sinking effort into the full workflow. Token read is a Phase 2 gate but cheap to do now.

---

## Auto-update / re-patch resilience

| Option | Description | Selected |
|--------|-------------|----------|
| Detect-and-warn on launch | launch-macos.sh checks stubs present + valid signature, warns to re-run install-macos.sh if missing. Low effort, high safety. | ✓ |
| Document only | README note to re-run install after updates. Least effort. | |
| Disable auto-update | Neutralize Squirrel feed. Most durable but invasive. | |

**User's choice:** Detect-and-warn on launch
**Notes:** Full auto re-patch (UPDATE-01) stays v2. Squirrel updates the untouched /Applications copy, leaving ours stale — the warning surfaces drift. Not disabling the updater (too invasive).

---

## Claude's Discretion

- Platform detection mechanism in stubs (`REAL_PLATFORM` vs `process.platform` — note frame-fix spoofs process.platform to darwin).
- Exact `dirs.js` branch shape and which cowork dirs stay XDG.
- Session directory name constant (PATH-03) — empirically verify in macOS asar.
- Whether `enable-cowork.py` is a no-op on the macOS build — dry-run verify.

## Deferred Ideas

- UPDATE-01: automatic re-patch detection after Squirrel overwrite (v2).
- Disabling the Squirrel updater (rejected for v1).
- Shared install-script helper library (deferred).
- macOS native features MACOS-01/02/03 (v2).
