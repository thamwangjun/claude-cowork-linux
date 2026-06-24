# Codebase Structure

**Analysis Date:** 2026-06-24

## Directory Layout

```
claude-cowork-linux/
├── stubs/                          # All custom Linux shim code
│   ├── @ant/
│   │   ├── claude-swift/
│   │   │   └── js/
│   │   │       └── index.js        # VM/spawn stub (primary: 2009 lines)
│   │   └── claude-native/
│   │       └── index.js            # Native addon stub (321 lines)
│   ├── cowork/                     # Orchestration + security-rail modules (26 files)
│   │   ├── asar_adapter.js         # Path aliasing for asar filesystem calls
│   │   ├── auto_permissions_cap.js # Phase 2: TTL cap on auto-permissions toggles
│   │   ├── bridge_canary.js        # Phase 4: alarm on unseen bridge channel suffixes
│   │   ├── cowork-plugin-shim.sh   # Plugin shim shell script
│   │   ├── credential_classifier.js# Credential detection and log redaction
│   │   ├── dirs.js                 # XDG path factory and VM→host translation
│   │   ├── eipc_channel.js         # EIPC channel name parser
│   │   ├── env_filter.js           # Env allowlist + spawn env filtering
│   │   ├── file_identity.js        # File identity/fingerprinting helpers
│   │   ├── file_registry.js        # Per-session file tracking registry
│   │   ├── file_watch_manager.js   # Filesystem watch state manager
│   │   ├── ipc_overrides.js        # IPC handler replacement registry
│   │   ├── ipc_tap.js              # IPC traffic logging
│   │   ├── linux_ipc_stubs.js      # Static stub responses for macOS-only IPCs
│   │   ├── mount_root_bound.js     # Phase 3: refuse overly-broad mount roots
│   │   ├── portal_shortcuts.js     # Portal/shortcut IPC stubs
│   │   ├── process_manager.js      # CLI subprocess spawning and lifecycle
│   │   ├── resume_coordinator.js   # Session resume strategy and retry
│   │   ├── scheduled_task_gate.js  # Phase 6: gate scheduled-task auto-approval
│   │   ├── session_normalization.js# Transcript message type filtering
│   │   ├── session_orchestrator.js # Full session lifecycle (1882 lines)
│   │   ├── session_store.js        # Session metadata persistence (782 lines)
│   │   ├── sessions_api.js         # Sessions API with CRLF guards
│   │   ├── startup_check.js        # Phase 7: startup self-test for wrapper rails
│   │   ├── stream_protocol.js      # CLI stdout JSON line parser
│   │   ├── tool_preflight_policy.js# Phase 5: per-tool auto-approval predicate
│   │   └── transcript_store.js     # JSONL transcript file discovery
│   └── frame-fix/
│       ├── frame-fix-entry.js      # Electron main entry (4 lines — bootstraps wrapper)
│       └── frame-fix-wrapper.js    # Early bootstrap and IPC intercept (1392 lines)
├── linux-app-extracted/            # Extracted Claude Desktop asar (generated, not edited)
│   ├── node_modules/               # Electron dependencies + symlinked stubs
│   ├── package.json                # Patched: "main" points to frame-fix-entry.js
│   └── resources/
│       ├── app.asar                # Upstream Claude Desktop app (read-only)
│       └── i18n/                   # Locale JSON files needed at runtime
├── tests/
│   └── node/
│       └── current-path/           # Node.js test files (29 *.test.cjs)
├── config/
│   └── hyprland/                   # Hyprland compositor config example
├── docs/
│   └── releases/                   # Release notes
├── .github/
│   ├── assets/icons/               # GitHub assets
│   ├── ISSUE_TEMPLATE/             # Issue templates
│   └── workflows/                  # CI workflow definitions
├── .planning/
│   ├── codebase/                   # Architecture analysis documents
│   ├── phases/                     # Phase planning docs
│   └── research/                   # Research notes
├── launch.sh                       # Primary launch script
├── launch-devtools.sh              # Launch with devtools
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
- Contains: Single `index.js` with `vm.spawn()`, `vm.kill()`, `vm.setEventCallbacks()`, binary path resolution, mount symlink creation, env filtering delegation
- Key files: `stubs/@ant/claude-swift/js/index.js`

**`stubs/@ant/claude-native/`:**
- Purpose: Replaces the macOS native Electron addon that provides keyboard constants, `xdg-open` auth, locale helpers, window control
- Contains: Single `index.js` that registers IPC stubs for all macOS-only handlers the webapp expects
- Key files: `stubs/@ant/claude-native/index.js`

**`stubs/cowork/`:**
- Purpose: All supporting orchestration and security-rail logic. Consumed by both native stubs and the frame-fix wrapper. Never loaded by the asar directly
- Contains: 26 focused modules covering IPC interception, session lifecycle, path management, security, persistence, stream parsing, and the Phase 1–7 security rails
- Key files: `stubs/cowork/session_orchestrator.js`, `stubs/cowork/dirs.js`, `stubs/cowork/session_store.js`, `stubs/cowork/ipc_overrides.js`, `stubs/cowork/credential_classifier.js`, `stubs/cowork/env_filter.js`

**`stubs/frame-fix/`:**
- Purpose: The bootstrap shim loaded as the Electron app's `"main"` entry before the asar's own code
- Contains: `frame-fix-entry.js` (4 lines, loads wrapper then asar main), `frame-fix-wrapper.js` (patches IPC registration, bridge, systemPreferences, wires security rails)
- Key files: `stubs/frame-fix/frame-fix-wrapper.js`

**`linux-app-extracted/`:**
- Purpose: Working copy of extracted Claude Desktop app; stubs are symlinked/copied here; `launch.sh` repacks it into an asar before each launch
- Contains: Patched `package.json`, `node_modules/` with stub modules, `resources/app.asar`
- Generated: Partially (populated by `install.sh`); the asar itself is upstream binary
- Committed: No (excluded from git; `index.js` is an untracked build artifact)

**`tests/node/current-path/`:**
- Purpose: Node.js unit and regression tests for all cowork stub modules and security rails
- Contains: 29 `.test.cjs` files, roughly one per module under test
- Key files: One test file per stub module, e.g., `session_orchestrator.test.cjs`, `dirs.test.cjs`, `mount_root_bound.test.cjs`

## Key File Locations

**Entry Points:**
- `stubs/frame-fix/frame-fix-entry.js`: Electron `"main"` — first code executed; loads wrapper then asar
- `stubs/frame-fix/frame-fix-wrapper.js`: Bootstrap shim — patches IPC, stubs APIs, wires security rails, initializes orchestration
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
- `stubs/cowork/env_filter.js`: Spawn env allowlist

**Security Rails:**
- `stubs/cowork/auto_permissions_cap.js`, `mount_root_bound.js`, `scheduled_task_gate.js`, `tool_preflight_policy.js`, `bridge_canary.js`, `startup_check.js`

**Patching Scripts:**
- `install.sh`: Apply all 4 patches, extract asar, set up symlinks
- `enable-cowork.py`: Python AST patcher that replaces the cowork feature gate function

**Testing:**
- `tests/node/current-path/*.test.cjs`: All test files
- `test-local.sh`: Runs tests via `node --test tests/node/current-path/*.test.cjs`

## Naming Conventions

**Files:**
- Stub modules: `snake_case.js` (e.g., `session_orchestrator.js`, `mount_root_bound.js`)
- Test files: `snake_case.test.cjs` mirroring the module name (e.g., `session_orchestrator.test.cjs`)
- Shell scripts: `kebab-case.sh` (e.g., `launch.sh`, `test-launch.sh`)
- Frame-fix files: `kebab-case.js` (e.g., `frame-fix-wrapper.js`, `frame-fix-entry.js`)

**Directories:**
- Stub namespaces follow npm scoped package convention: `stubs/@ant/claude-swift/js/`
- Orchestration and security-rail modules flat in `stubs/cowork/` (no subdirectories)
- Tests flat in `tests/node/current-path/`

**Exports:**
- Factory functions named `create<ModuleName>()` returning plain objects (e.g., `createSessionOrchestrator()`, `createSessionStore()`, `createDirs()`, `createAutoPermissionsCap()`)
- Predicate-style rails export the predicate plus constants (e.g., `isMountRootTooBroad`, `runStartupCheck`/`defaultLogPath`, `DEFAULT_CAP_MS`)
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

**New security rail / guard:**
- Implementation: `stubs/cowork/<rail_name>.js` as a pure predicate or small factory closure
- Wire it in `stubs/frame-fix/frame-fix-wrapper.js` at the IPC or spawn boundary; register it with `startup_check.js` if it is load-bearing
- Tests: `tests/node/current-path/<rail_name>.test.cjs`

**New path or directory:**
- Register in `stubs/cowork/dirs.js` inside `createDirs()` return object
- Tests: `tests/node/current-path/dirs.test.cjs`

**New credential pattern to redact:**
- Add prefix to the token prefix list in `stubs/cowork/credential_classifier.js`
- Tests: `tests/node/current-path/credential_classifier.test.cjs`

**New allowlisted env var:**
- Add to `ENV_ALLOWLIST` or `ADDITIONAL_ENV_ALLOWLIST` in `stubs/cowork/env_filter.js`
- Tests: `tests/node/current-path/env_filter.test.cjs`

**New utility module:**
- Implementation: `stubs/cowork/<module_name>.js` using factory function pattern
- Tests: `tests/node/current-path/<module_name>.test.cjs`
- Import in consuming modules via relative path (e.g., `require('./module_name.js')`)

## Special Directories

**`linux-app-extracted/`:**
- Purpose: Working copy of the Claude Desktop Electron app with stubs injected
- Generated: Populated by `install.sh` from a downloaded DMG; `launch.sh` repacks it before each run
- Committed: No — `index.js` (asar-internal IPC handler setup) is an untracked build artifact; edit it directly here then repack via `launch.sh`

**`.planning/`:**
- Purpose: Codebase analysis (`codebase/`), phase planning (`phases/`), and research notes (`research/`) consumed by planning and execution tooling
- Generated: Yes (by analysis/planning tooling)
- Committed: Yes

**`stubs/@ant/`:**
- Purpose: Mimics the npm scoped package paths that the asar's `require()` calls resolve to; symlinked into `linux-app-extracted/node_modules/@ant/`
- Generated: No — source controlled
- Committed: Yes

---

*Structure analysis: 2026-06-24*
