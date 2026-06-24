---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: executing
stopped_at: Phase 1 context gathered
last_updated: "2026-06-24T08:02:55.148Z"
last_activity: 2026-06-24 -- Phase 01 execution started
progress:
  total_phases: 3
  completed_phases: 0
  total_plans: 4
  completed_plans: 2
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-04-15)

**Core value:** Cowork works on the host OS by replacing the Swift native addon with a JS stub that spawns Claude Code CLI directly — no VM, no proxy, no macOS-only constraint.
**Current focus:** Phase 01 — install-foundation

## Current Position

Phase: 01 (install-foundation) — EXECUTING
Plan: 3 of 4
Status: Ready to execute
Last activity: 2026-06-24 -- Phase 01 execution started

Progress: [░░░░░░░░░░] 0%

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

### Pending Todos

None yet.

### Blockers/Concerns

- **Phase 1 pre-check**: Verify macOS session directory name (`local-agent-mode-sessions` vs `claude-code-sessions`) in macOS asar before writing `dirs.js` macOS branch. MEDIUM confidence.
- **Phase 2 gate**: `CLAUDE_CODE_OAUTH_TOKEN` presence in macOS `vm.spawn()` env vars is an empirical unknown. Must confirm on first test run before building session features. MEDIUM/LOW confidence.
- **Phase 2 gate**: Confirm `Claude.app/Contents/MacOS/Claude` accepts a custom `.asar` argument under hardened runtime. LOW confidence — 30-min empirical test needed.

## Session Continuity

Last session: 2026-06-24T08:02:36.490Z
Stopped at: Phase 1 context gathered
Resume file: .planning/phases/01-install-foundation/01-CONTEXT.md
