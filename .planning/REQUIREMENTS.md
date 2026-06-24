# Requirements: Claude Cowork — Native macOS Port

**Defined:** 2026-04-15
**Core Value:** Cowork works on the host OS by replacing the Swift native addon with a JS stub that spawns Claude Code CLI directly — no VM, no proxy, no macOS-only constraint.

## v1 Requirements

Requirements for the macOS native port. All map to roadmap phases.

### Install Infrastructure

- [x] **INST-01**: Developer can run `install-macos.sh` to disable `EnableEmbeddedAsarIntegrityValidation` and `OnlyLoadAppFromAsar` fuses in the Claude.app Framework binary
- [x] **INST-02**: `install-macos.sh` repacks `app.asar` with macOS-specific patches (entry-point redirect and stub replacement only; titlebar and resource-path patches skipped)
- [x] **INST-03**: `install-macos.sh` updates `ElectronAsarIntegrity` hash in `Info.plist` after asar repack
- [x] **INST-04**: `install-macos.sh` ad-hoc re-signs `Claude.app` bundle via `codesign --force --deep --sign -`
- [x] **INST-05**: `install-macos.sh` removes `com.apple.quarantine` extended attribute from `Claude.app` after signing
- [x] **INST-06**: `launch-macos.sh` launches Claude Desktop on macOS without `--password-store`, Wayland, or Ozone flags

### Path & Storage

- [x] **PATH-01**: `dirs.js` returns `~/Library/Application Support/Claude` as config root when `process.platform === 'darwin'`
- [x] **PATH-02**: `asar_adapter.js` disables `DEFAULT_FILESYSTEM_PATH_ALIASES` when `REAL_PLATFORM === 'darwin'` (current aliases translate correct macOS paths to non-existent XDG paths)
- [x] **PATH-03**: Correct macOS session directory name is empirically verified (whether macOS uses `local-agent-mode-sessions` or `claude-code-sessions`) and used in `dirs.js`

### Process & Auth

- [x] **PROC-01**: `resolveClaudeBinaryPath()` includes macOS Homebrew candidates: `/opt/homebrew/bin/claude` (Apple Silicon) and `/usr/local/bin/claude` (Intel) — Dock-launched Electron does not inherit shell PATH
- [x] **PROC-02**: `CLAUDE_CODE_OAUTH_TOKEN` presence in macOS `vm.spawn()` env vars is verified on first test run and auth flow documented in `CLAUDE.md`
- [x] **PROC-03**: `enable-cowork.py` patch applied to macOS asar during install (verified to activate Cowork, or confirmed no-op if macOS already returns supported)

### Platform Compatibility

- [x] **PLAT-01**: `frame-fix-wrapper.js` guards TMPDIR fix, disclaimer binary creation, graceful-quit-on-close, and global shortcut default behind `REAL_PLATFORM === 'linux'`
- [x] **PLAT-02**: `frame-fix-wrapper.js` bridge `forwardEvent` platform check replaced with semantic `NO_MITM_PROXY` flag so CLI responses are not silently dropped on macOS
- [x] **PLAT-03**: `claude-native/index.js` uses `open` on darwin instead of `xdg-open` for auth URL opening and file reveal
- [x] **PLAT-04**: `sessions_api.js` `/proc/self/fd` usage guarded behind Linux platform check to avoid ENOENT crashes on macOS

### Feature Parity

- [ ] **FEAT-01**: `revealInFinder` uses `open -R <path>` on macOS to reveal files in Finder
- [ ] **FEAT-02**: `getSystemTheme` returns real macOS dark/light mode via `nativeTheme.shouldUseDarkColors` on darwin instead of stub value
- [ ] **FEAT-03**: Cowork sessions survive Claude Desktop restarts on macOS (session ID, transcript history, resume all work)
- [ ] **FEAT-04**: `symlinkGlobalConfig()` correctly creates global config symlinks in macOS session dirs (skills, hooks, commands, CLAUDE.md)

## v2 Requirements

Deferred. Tracked but not in current roadmap.

### macOS Native Features

- **MACOS-01**: Login items respect `getLoginItemSettings` / `setLoginItemSettings` via Electron's native API (currently stub-disabled)
- **MACOS-02**: Dock icon badge via `app.dock.setBadge()` for pending notifications
- **MACOS-03**: `--no-sandbox` flag removed from macOS launch (needs empirical validation that macOS sandbox works correctly with our stub setup)

### Auto-update Resilience

- **UPDATE-01**: `install-macos.sh` detects if Squirrel auto-updater has overwritten the patched `Claude.app` and re-applies patches

## Out of Scope

| Feature | Reason |
|---------|--------|
| Distribution, notarization, App Store | macOS signing requirements for distribution are a separate project; personal use only for v1 |
| Windows support | Not targeted |
| VM-based Cowork on macOS | This project replaces the VM approach — no compatibility layer needed |
| MITM proxy auth path | We bypass the VM entirely; auth goes directly through CLI's credential store |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| INST-01 | Phase 1 | Complete |
| INST-02 | Phase 1 | Complete |
| INST-03 | Phase 1 | Complete |
| INST-04 | Phase 1 | Complete |
| INST-05 | Phase 1 | Complete |
| INST-06 | Phase 1 | Complete |
| PATH-01 | Phase 1 | Complete |
| PATH-02 | Phase 1 | Complete |
| PATH-03 | Phase 1 | Complete |
| PROC-01 | Phase 2 | Complete |
| PROC-02 | Phase 2 | Complete |
| PROC-03 | Phase 2 | Complete |
| PLAT-01 | Phase 1 | Complete |
| PLAT-02 | Phase 2 | Complete |
| PLAT-03 | Phase 2 | Complete |
| PLAT-04 | Phase 1 | Complete |
| FEAT-01 | Phase 3 | Pending |
| FEAT-02 | Phase 3 | Pending |
| FEAT-03 | Phase 3 | Pending |
| FEAT-04 | Phase 3 | Pending |

**Coverage:**

- v1 requirements: 20 total
- Mapped to phases: 20/20 ✓
- Unmapped: 0

---
*Requirements defined: 2026-04-15*
*Last updated: 2026-04-15 after roadmap creation*
