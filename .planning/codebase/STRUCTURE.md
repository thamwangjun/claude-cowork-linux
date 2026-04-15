# Codebase Structure

**Analysis Date:** 2026-04-15

## Directory Layout

```
claude-cowork-linux/
├── stubs/                          # All custom Linux shim code
│   ├── @ant/
│   │   ├── claude-swift/
│   │   │   └── js/
│   │   │       └── index.js        # VM/spawn stub (primary: 1914 lines)
│   │   └── claude-native/
│   │       └── index.js            # Native addon stub (321 lines)
│   ├── cowork/                     # Orchestration modules (15 files)
│   │   ├── asar_adapter.js         # Path aliasing for asar filesystem calls
│   │   ├── credential_classifier.js# Credential detection and log redaction
│   │   ├── dirs.js                 # XDG path factory and VM→host translation
│   │   ├── eipc_channel.js         # EIPC channel name parser
│   │   ├── file_identity.js        # File identity/fingerprinting helpers
│   │   ├── file_registry.js        # Per-session file tracking registry
│   │   ├── file_watch_manager.js   # Filesystem watch state manager
│   │   ├── ipc_overrides.js        # IPC handler replacement registry
│   │   ├── ipc_tap.js              # IPC traffic logging
│   │   ├── linux_ipc_stubs.js      # Static stub responses for macOS-only IPCs
│   │   ├── portal_shortcuts.js     # Portal/shortcut IPC stubs
│   │   ├── process_manager.js      # CLI subprocess spawning and lifecycle
│   │   ├── resume_coordinator.js   # Session resume strategy and retry
│   │   ├── session_normalization.js# Transcript message type filtering
│   │   ├── session_orchestrator.js # Full session lifecycle (1848 lines)
│   │   ├── session_store.js        # Session metadata persistence (752 lines)
│   │   ├── sessions_api.js         # Sessions HTTP API with CRLF guards
│   │   ├── stream_protocol.js      # CLI stdout JSON line parser
│   │   └── transcript_store.js     # JSONL transcript file discovery
│   └── frame-fix/
│       ├── frame-fix-entry.js      # Electron main entry (4 lines — bootstraps wrapper)
│       └── frame-fix-wrapper.js    # Early bootstrap and IPC intercept (1178 lines)
├── linux-app-extracted/            # Extracted Claude Desktop asar (generated, not edited)
│   ├── frame-fix-entry.js          # Symlinked/copied entry point
│   ├── frame-fix-wrapper.js        # Symlinked/copied wrapper
│   ├── node_modules/               # Electron dependencies
│   ├── package.json                # Patched: "main" points to frame-fix-entry.js
│   └── resources/
│       ├── app.asar                # Upstream Claude Desktop app (read-only)
│       └── i18n/                   # Locale JSON files needed at runtime
├── tests/
│   └── node/
│       └── current-path/           # Node.js test files (22 test files, *.test.cjs)
├── config/
│   └── hyprland/                   # Hyprland compositor config example
├── docs/
│   └── releases/                   # Release notes
├── .github/
│   ├── assets/icons/               # GitHub assets
│   ├── ISSUE_TEMPLATE/             # Issue templates
│   └── workflows/                  # CI workflow definitions
├── .planning/
│   └── codebase/                   # Architecture analysis documents
├── launch.sh                       # Primary launch script
├── install.sh                      # Install + patch application script
├── test-launch.sh                  # Test launch with patch reapplication
├── test-local.sh                   # Local test runner
├── validate.sh                     # Validation script
├── fetch-dmg.js                    # Auto-download Claude Desktop DMG
├── enable-cowork.py                # Python AST patcher for cowork feature gate
├── index.js                        # Asar-internal IPC handler setup (untracked artifact)
├── package.json                    # Project manifest (devDependencies only)
├── PKGBUILD                        # Arch Linux package build script
├── mise.toml                       # mise version manager config
└── CLAUDE.md                       # Comprehensive developer documentation
```

## Directory Purposes

**`stubs/@ant/claude-swift/js/`:**
- Purpose: Replaces the macOS Swift VM native addon entirely. The asar `require()`s this module and calls `module.default.vm.spawn()` to launch CLI processes
- Contains: Single `index.js` with `vm.spawn()`, `vm.kill()`, `vm.setEventCallbacks()`, binary path resolution, mount symlink creation, env filtering
- Key files: `stubs/@ant/claude-swift/js/index.js`

**`stubs/@ant/claude-native/`:**
- Purpose: Replaces the macOS native Electron addon that provides keyboard constants, `xdg-open` auth, locale helpers, window control
- Contains: Single `index.js` that registers IPC stubs for all macOS-only handlers the webapp expects
- Key files: `stubs/@ant/claude-native/index.js`

**`stubs/cowork/`:**
- Purpose: All supporting orchestration logic. These modules are consumed by both native stubs and the frame-fix wrapper. Never loaded by the asar directly
- Contains: 15 focused modules covering IPC interception, session lifecycle, path management, security, persistence, stream parsing
- Key files: `stubs/cowork/session_orchestrator.js`, `stubs/cowork/dirs.js`, `stubs/cowork/session_store.js`, `stubs/cowork/ipc_overrides.js`, `stubs/cowork/credential_classifier.js`

**`stubs/frame-fix/`:**
- Purpose: The bootstrap shim loaded as the Electron app's `"main"` entry before the asar's own code
- Contains: `frame-fix-entry.js` (4 lines, loads wrapper then asar main), `frame-fix-wrapper.js` (patches IPC registration, bridge, systemPreferences)
- Key files: `stubs/frame-fix/frame-fix-wrapper.js`

**`linux-app-extracted/`:**
- Purpose: Working copy of extracted Claude Desktop app; stubs are symlinked/copied here; `launch.sh` repacks it into an asar before each launch
- Contains: Patched `package.json`, `frame-fix-entry.js`, `frame-fix-wrapper.js`, `node_modules/` with stub modules, `resources/app.asar`
- Generated: Partially (populated by `install.sh`); the asar itself is upstream binary
- Committed: No (excluded from git, `index.js` described as untracked build artifact)

**`tests/node/current-path/`:**
- Purpose: Node.js unit and regression tests for all cowork stub modules
- Contains: 22 `.test.cjs` files, one per module under test
- Key files: One test file per stub module, e.g., `session_orchestrator.test.cjs`, `dirs.test.cjs`, `credential_classifier.test.cjs`

## Key File Locations

**Entry Points:**
- `stubs/frame-fix/frame-fix-entry.js`: Electron `"main"` — first code executed; loads wrapper then asar
- `stubs/frame-fix/frame-fix-wrapper.js`: Bootstrap shim — patches IPC, stubs APIs, initializes orchestration
- `stubs/@ant/claude-swift/js/index.js`: VM spawn stub — called by asar to launch Claude Code CLI

**Configuration:**
- `package.json`: Project devDependencies (`@electron/asar`, `devtron`)
- `mise.toml`: Runtime version pinning
- `PKGBUILD`: Arch Linux package definition including locale file placement

**Core Logic:**
- `stubs/cowork/session_orchestrator.js`: Session start/stop/resume, mount symlinks, global config symlinks
- `stubs/cowork/dirs.js`: All XDG paths, VM→host path translation
- `stubs/cowork/ipc_overrides.js`: IPC handler override registry with file read, MIME handling
- `stubs/cowork/credential_classifier.js`: Credential redaction used in all log paths

**Patching Scripts:**
- `install.sh`: Apply all 4 patches, extract asar, set up symlinks
- `enable-cowork.py`: Python AST patcher that replaces the cowork feature gate function

**Testing:**
- `tests/node/current-path/*.test.cjs`: All test files
- `test-local.sh`: Runs tests via `node --test tests/node/current-path/*.test.cjs`

## Naming Conventions

**Files:**
- Stub modules: `snake_case.js` (e.g., `session_orchestrator.js`, `credential_classifier.js`)
- Test files: `snake_case.test.cjs` mirroring the module name (e.g., `session_orchestrator.test.cjs`)
- Shell scripts: `kebab-case.sh` (e.g., `launch.sh`, `test-launch.sh`, `fetch-dmg.js`)
- Frame-fix files: `kebab-case.js` (e.g., `frame-fix-wrapper.js`, `frame-fix-entry.js`)

**Directories:**
- Stub namespaces follow npm scoped package convention: `stubs/@ant/claude-swift/js/`
- Orchestration modules flat in `stubs/cowork/` (no subdirectories)
- Tests flat in `tests/node/current-path/`

**Exports:**
- Factory functions named `create<ModuleName>()` returning plain objects (e.g., `createSessionOrchestrator()`, `createSessionStore()`, `createDirs()`)
- Utility functions exported individually at module bottom via `module.exports = { ... }`

## Where to Add New Code

**New IPC handler override:**
- Implementation: `stubs/cowork/ipc_overrides.js` — add entry to the override registry object
- Stub responses: `stubs/cowork/linux_ipc_stubs.js` — add static response constants
- Tests: `tests/node/current-path/ipc_overrides.test.cjs`

**New session lifecycle step:**
- Primary code: `stubs/cowork/session_orchestrator.js`
- Supporting logic: `stubs/cowork/process_manager.js` (if subprocess-related)
- Tests: `tests/node/current-path/session_orchestrator.test.cjs`

**New path or directory:**
- Register in `stubs/cowork/dirs.js` inside `createDirs()` return object
- Tests: `tests/node/current-path/dirs.test.cjs`

**New credential pattern to redact:**
- Add prefix to `TOKEN_PREFIXES` array in `stubs/cowork/credential_classifier.js`
- Tests: `tests/node/current-path/credential_classifier.test.cjs`

**New utility module:**
- Implementation: `stubs/cowork/<module_name>.js` using factory function pattern
- Tests: `tests/node/current-path/<module_name>.test.cjs`
- Import in consuming modules via relative path (e.g., `require('./module_name.js')`)

## Special Directories

**`linux-app-extracted/`:**
- Purpose: Working copy of the Claude Desktop Electron app with stubs injected
- Generated: Populated by `install.sh` from a downloaded DMG; `launch.sh` repacks it before each run
- Committed: No — `index.js` (the asar-internal IPC handler setup file) is described as an untracked build artifact; edit it directly in this directory then repack via `launch.sh`

**`.planning/codebase/`:**
- Purpose: Architecture analysis documents consumed by planning and execution tooling
- Generated: Yes (by analysis tooling)
- Committed: Yes

**`stubs/@ant/`:**
- Purpose: Mimics the npm scoped package paths that the asar's `require()` calls resolve to; these directories are symlinked into `linux-app-extracted/node_modules/@ant/`
- Generated: No — source controlled
- Committed: Yes

---

*Structure analysis: 2026-04-15*
