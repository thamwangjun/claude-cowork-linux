# Roadmap: Claude Cowork — Native macOS Port

## Overview

Port the existing Linux Cowork layer to macOS native by adapting the JS-stub-replaces-Swift-addon approach that already works on Linux. Three phases: (1) get the app to launch cleanly on macOS with correct paths and no crashes, (2) get a Cowork message to send and receive a response end-to-end, (3) bring macOS behaviors to full parity with Linux.

## Phases

**Phase Numbering:**

- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Install & Foundation** - App launches on macOS with Electron fuses disabled, asar patched, paths correct, and no Linux-specific crashes (completed 2026-06-24)
- [ ] **Phase 2: First Message** - Cowork session sends a message and receives a CLI response on macOS (in progress — gap closure)
- [ ] **Phase 3: Parity** - macOS behaviors match Linux parity — sessions persist across restarts, native file reveal, real system theme, global config symlinks

## Phase Details

### Phase 1: Install & Foundation

**Goal**: macOS Claude Desktop launches with our JS stub loaded, session storage routed to the correct macOS paths, and no Linux-specific code paths crashing on launch
**Depends on**: Nothing (first phase)
**Requirements**: INST-01, INST-02, INST-03, INST-04, INST-05, INST-06, PATH-01, PATH-02, PATH-03, PLAT-01, PLAT-04
**Success Criteria** (what must be TRUE):

  1. Running `install-macos.sh` produces a patched `Claude.app` that macOS Gatekeeper accepts (no "app is damaged" prompt, no quarantine block)
  2. Claude Desktop opens on macOS and the Cowork feature is visible in the UI (feature gate active)
  3. No crash or ENOENT error occurs on launch from Linux-only code paths (disclaimer binary creation, `/proc/self/fd` access, Wayland flags)
  4. Session storage directory is created under `~/Library/Application Support/Claude/` (not under XDG paths)
  5. The asar path aliases that translate macOS paths to XDG paths are inactive on darwin**Plans**: 4 plans

**Wave 1**

  - [x] 01-01-PLAN.md — Empirical-unknowns gate: prove fuse-flip+repack+re-sign launches; resolve PATH-03 / OAuth / enable-cowork findings (D-06/D-07)

**Wave 2** *(blocked on Wave 1 completion)*

  - [x] 01-02-PLAN.md — macOS platform branches in the five stub seams (dirs.js, asar_adapter.js, sessions_api.js, frame-fix-wrapper.js + tests)

**Wave 3** *(blocked on Wave 2 completion)*

  - [x] 01-03-PLAN.md — install-macos.sh end-to-end bundle-patching pipeline (copy → fuses → 2 patches → repack → hash → re-sign → de-quarantine)

**Wave 4** *(blocked on Wave 3 completion)*

  - [x] 01-04-PLAN.md — launch-macos.sh flag-free launcher + D-08 drift warning + launch acceptance

### Phase 2: First Message

**Goal**: A Cowork session on macOS successfully spawns the Claude Code CLI, passes authentication, and returns a visible response in the UI
**Depends on**: Phase 1
**Requirements**: PROC-01, PROC-02, PROC-03, PLAT-02, PLAT-03
**Success Criteria** (what must be TRUE):

  1. Claude Code CLI binary is found and spawned on both Apple Silicon (`/opt/homebrew/bin/claude`) and Intel (`/usr/local/bin/claude`) Macs when launched from the Dock
  2. A Cowork message sent from the UI receives a visible response — CLI output is not silently dropped
  3. Auth succeeds: no 401 errors in logs, CLI connects to `api.anthropic.com`, response appears in the UI
  4. `CLAUDE_CODE_OAUTH_TOKEN` presence in macOS `vm.spawn()` env vars is empirically confirmed and documented in `CLAUDE.md`
  5. `open` is used (not `xdg-open`) when the app needs to open a URL on macOS

**Plans**: 3 plans

**Wave 1**

  - [x] 02-01-PLAN.md — Wave 0 tests + three stub changes (binary candidates, URL opener, NO_MITM_PROXY) + live first-message empirical gate

**Wave 2** *(gap closure, blocked on Wave 1 completion)*

  - [ ] 02-02-PLAN.md — Bridge-patch log visibility: _bridgeTrace helper + activeSessions guard
  - [ ] 02-03-PLAN.md — vm.spawn() Promise fix: return awaitable + fix parameter mismatch (cwd/oneShot)

### Phase 3: Parity

**Goal**: macOS Cowork behavior matches Linux parity — sessions survive restarts, global config is available in sessions, and native macOS behaviors replace Linux stubs
**Depends on**: Phase 2
**Requirements**: FEAT-01, FEAT-02, FEAT-03, FEAT-04
**Success Criteria** (what must be TRUE):

  1. After restarting Claude Desktop on macOS, existing Cowork sessions are listed and their transcript history is accessible
  2. Sending a new message in a resumed session continues the conversation correctly (CLI `--resume` works on macOS)
  3. Global config (skills, hooks, commands, CLAUDE.md) is available inside Cowork sessions on macOS via symlinks in the session dir
  4. Right-clicking a file in a Cowork session and choosing "Reveal in Finder" opens the correct folder in Finder (using `open -R`)
  5. The system theme reported to the UI reflects the actual macOS dark/light mode setting

**Plans**: TBD

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Install & Foundation | 4/4 | Complete   | 2026-06-24 |
| 2. First Message | 1/3 | In progress (gap closure) | - |
| 3. Parity | 0/TBD | Not started | - |
