---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: verifying
stopped_at: Completed 02-01-PLAN.md — Tasks 1 & 2 done, Task 3 checkpoint pending human live gate
last_updated: "2026-06-24T14:05:45.037Z"
last_activity: 2026-06-24 -- Phase 02 execution started
progress:
  total_phases: 3
  completed_phases: 2
  total_plans: 5
  completed_plans: 5
  percent: 67
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-04-15)

**Core value:** Cowork works on the host OS by replacing the Swift native addon with a JS stub that spawns Claude Code CLI directly — no VM, no proxy, no macOS-only constraint.
**Current focus:** Phase 02 — first-message

## Current Position

Phase: 02 (first-message) — EXECUTING
Plan: 1 of 1
Status: Phase complete — ready for verification
Last activity: 2026-06-24 -- Phase 02 execution started

Progress: [██░░░░░░░░] 25%

## Performance Metrics

**Velocity:**

- Total plans completed: 0
- Average duration: —
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**

- Last 5 plans: —
- Trend: —

*Updated after each plan completion*
| Phase 01 P01 | 2min | 4 tasks | 5 files |
| Phase 01 P02 | 17min | 3 tasks | 11 files |
| Phase 01 P03 | 4min | 3 tasks | 1 file |
| Phase 01 P04 | 25min | 2 tasks | 1 files |
| Phase 02 P01 | 4min | 2 tasks | 5 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- Init: Platform-aware single codebase (not a fork) — `REAL_PLATFORM` branching in 5 files
- Init: JS stub replaces Swift native addon on macOS — same approach as Linux
- Init: CLI assumed pre-authenticated on macOS via symlinked credential store
- [Phase ?]: 01-01: D-06.1 GO — macOS bundle-patching launches under hardened runtime; D-07 fallback not needed
- [Phase ?]: 01-01: macOS session-dir literal = local-agent-mode-sessions; CLAUDE_CODE_OAUTH_TOKEN PRESENT in macOS vm.spawn() env (Phase 2 auth de-risked)
- [Phase ?]: 01-02: macOS dirs.js darwin branch routes claudeConfigRoot to ~/Library/Application Support/Claude; PATH-03 literal local-agent-mode-sessions shared with Linux
- [Phase ?]: 01-02: A6 — VM-bundle markers folded into the frame-fix Linux guard (macOS has the real claudevm.bundle); asar alias list emptied explicitly on darwin (Pitfall 11)
- [Phase ?]: 01-02: all darwin branches driven by injectable platform (never spoofed live process.platform); full current-path suite exits 0 on both darwin and linux (469 tests)
- [Phase ?]: 01-03: install-macos.sh implements INST-01..05 (ditto-copy -> flipFuses -> extract -> bake stubs -> 2-of-4 patch -> repack -> Info.plist hash -> ad-hoc re-sign -> de-quarantine); official /Applications bundle never written (D-01)
- [Phase ?]: 01-03: exactly 2 patch categories on macOS (entry-point + stubs); titlebar + resource-path SKIPPED (INST-02); enable-cowork.py kept live; fuse target Contents/MacOS/Claude
- [Phase ?]: 01-03: repack+seal wired as one unit so hash->re-sign->de-quarantine always follows an asar change (Pitfall 2); identifier preservation asserted (Pitfall 12)
- [Phase ?]: 01-04: launch acceptance ACCEPT — all 6 Phase 1 criteria confirmed live on macOS; phase-completing gate is GO
- [Phase ?]: D-01: macOS binary candidates ordered Homebrew-first — /opt/homebrew before /usr/local for Apple Silicon priority
- [Phase ?]: D-07: NO_MITM_PROXY = true is documentation only; patchBridgeForwardEvent IIFE unconditional on both macOS and Linux
- [Phase ?]: D-08: global.__coworkRealPlatform propagated from frame-fix-wrapper.js to late-loaded stubs claude-swift and claude-native

### Pending Todos

None yet.

### Blockers/Concerns

- **Phase 1 pre-check**: Verify macOS session directory name (`local-agent-mode-sessions` vs `claude-code-sessions`) in macOS asar before writing `dirs.js` macOS branch. MEDIUM confidence.
- **Phase 2 gate**: `CLAUDE_CODE_OAUTH_TOKEN` presence in macOS `vm.spawn()` env vars is an empirical unknown. Must confirm on first test run before building session features. MEDIUM/LOW confidence.
- **Phase 2 gate**: Confirm `Claude.app/Contents/MacOS/Claude` accepts a custom `.asar` argument under hardened runtime. LOW confidence — 30-min empirical test needed.

## Session Continuity

Last session: 2026-06-24T14:05:45.033Z
Stopped at: Completed 02-01-PLAN.md — Tasks 1 & 2 done, Task 3 checkpoint pending human live gate
Resume file: .planning/phases/02-first-message/02-01-SUMMARY.md
