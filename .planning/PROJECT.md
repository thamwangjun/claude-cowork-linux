# Claude Cowork — Native Cross-Platform Port

## What This Is

A cross-platform port of Claude Desktop's Cowork (Local Agent Mode) that runs the Claude Code CLI directly on the host OS — no Ubuntu VM required. Originally built for Linux, the project is now expanding to macOS so macOS users can run Cowork natively without the VM overhead. Both platforms share a single codebase with platform-aware runtime behavior.

## Core Value

Cowork works on the host OS by replacing the Swift native addon with a JS stub that spawns Claude Code CLI directly — no VM, no proxy, no macOS-only constraint.

## Requirements

### Validated

<!-- Existing Linux port capabilities — shipped and working. -->

- ✓ Claude Desktop loads and runs on Linux — existing
- ✓ Cowork feature gate enabled (AST-based platform patch) — existing
- ✓ Swift native addon replaced by JS stub (`vm.spawn()`, `vm.kill()`, `filterEnv()`) — existing
- ✓ Claude Code CLI spawned as direct subprocess on Linux host — existing
- ✓ Session lifecycle managed (start, stop, resume, message routing) — existing
- ✓ Session persistence across restarts (sessions.json, hydration) — existing
- ✓ Transcript history stored and retrieved — existing
- ✓ Global config symlinked into session dir (skills, hooks, commands, CLAUDE.md) — existing
- ✓ CLAUDE_CODE_OAUTH_TOKEN auth passthrough — existing
- ✓ Resource path patch resilient to minifier variable renames — existing
- ✓ IPC handler intercepts for all Cowork-related EIPC channels — existing
- ✓ 215+ test suite covering stubs and security invariants — existing

### Active

<!-- macOS native port — current work. -->

- [ ] macOS paths supported in `dirs.js` (`~/Library/Application Support/Claude` vs XDG)
- [ ] macOS Claude Code CLI binary discovery (`/opt/homebrew/bin/claude`, `/usr/local/bin/claude`, etc.)
- [ ] Platform-conditional patches in `install.sh` (titlebar removal skipped on macOS, resource path patch assessed)
- [ ] macOS asar location and native addon load path identified and replaced
- [ ] JS stub runtime platform detection (`process.platform === 'darwin'` vs `'linux'`)
- [ ] `launch.sh` (or equivalent entry point) works on macOS (no Wayland/Ozone flags)
- [ ] Cowork sends a message and receives a response on macOS without VM involvement
- [ ] Session persistence and transcript history work on macOS (same parity as Linux)
- [ ] Global config symlinks work on macOS session dirs

### Out of Scope

- macOS distribution, packaging, code signing, notarization — macOS signing requirements make distribution a separate project
- Windows support — not targeted
- VM-based Cowork — this project replaces the VM approach entirely
- Modifying the upstream asar beyond the 4 established patch categories

## Context

The original macOS Claude Desktop uses a real Swift binary (`@anthropic/claude-swift`) to spawn an Ubuntu VM, which runs Claude Code CLI inside it. Auth passes through a MITM proxy in the VM. This project already solved the equivalent problem for Linux by replacing the Swift binary with a JS stub that spawns CLI directly. The macOS port adapts this approach: same JS stub, same session orchestration, same IPC intercept — but with macOS-specific paths and binary discovery, and no need for MITM auth (the CLI on macOS is already authenticated through its existing credential store, symlinked into each session dir via `symlinkGlobalConfig`).

Key architectural facts that inform implementation:
- The JS stub and session orchestration layers are largely platform-agnostic today
- `dirs.js` is the primary file needing macOS path variants
- `install.sh` patch selection needs platform branching (titlebar patch is Linux-only; resource path patch may not be needed on macOS)
- macOS asar lives at `/Applications/Claude.app/Contents/Resources/app.asar` (not fetched from DMG)
- The frame-fix-wrapper's platform spoofing needs review for macOS (currently spoofs for Linux)

## Constraints

- **Tech Stack**: Node.js stubs only — no compiled native code, no Swift — survives Claude Desktop updates without recompilation
- **Compatibility**: Must not break the existing Linux port — all changes are additive or platform-conditional
- **Asar integrity**: Only the 4 established patch categories are applied to the upstream asar; no new patch categories without explicit discussion
- **Security**: Auth-related env var values never logged unredacted; spawned commands always use argument arrays, never string interpolation

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Platform-aware single codebase (not a fork) | Keeps Linux and macOS in sync; shared test suite catches regressions | — Pending |
| JS stub replaces Swift native addon on macOS | Same approach that works on Linux; no native compilation required | — Pending |
| CLI assumed pre-authenticated on macOS | macOS Claude Code CLI already holds credentials; symlinkGlobalConfig brings them into session scope | — Pending |

---
*Last updated: 2026-04-15 after initialization*

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state
