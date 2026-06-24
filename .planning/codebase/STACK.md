# Technology Stack

**Analysis Date:** 2026-06-24

## Languages

**Primary:**
- JavaScript (CommonJS/Node.js) - All stub modules in `stubs/`, all test files in `tests/node/`
- Bash - Launch scripts (`launch.sh`, `install.sh`, `test-launch.sh`, `test-local.sh`, `validate.sh`)

**Secondary:**
- Python - Patch application script (`patches/enable-cowork.py`) — AST-based function replacement in minified JS
- Shell (POSIX) - Plugin shim (`stubs/cowork/cowork-plugin-shim.sh`)

## Runtime

**Environment:**
- Node.js 24 (configured via `mise.toml`: `node = "24"`)
- Minimum Node.js >=22.0.0 (declared in `linux-app-extracted/package.json` `engines` field)
- Runs inside Electron 40.4.1's Node.js runtime (as part of the app process)

**Package Manager:**
- npm — root `package.json` now ships a committed `package-lock.json` (lockfileVersion 3)
- npm listed as makedepend in `PKGBUILD`
- Stubs in `stubs/` use no npm dependencies at runtime (Node.js built-ins + Electron peer only)

## Frameworks

**Core:**
- Electron 40.4.1 (declared in `linux-app-extracted/package.json`) — hosts the Claude Desktop webapp in a BrowserWindow, provides `ipcMain`, `safeStorage`, `app`, `BrowserWindow`, `systemPreferences` APIs used throughout `stubs/`

**Testing:**
- Node.js built-in test runner (`node --test`) — used via `node --test tests/node/current-path/*.test.cjs`
- No external test framework (Jest/Vitest not present in root `package.json`)

**Build/Dev:**
- `@electron/asar` ^3.2.0 (resolved 3.4.1 in `package-lock.json`) — packs `linux-app-extracted/` into `app.asar` on every launch
- `devtron` ^1.4.0 — Electron DevTools extension (dev only)

## Key Dependencies

**Root project (`package.json`, version 4.0.0):**
- devDependencies only: `@electron/asar` ^3.2.0, `devtron` ^1.4.0
- No runtime npm dependencies — all stub code relies on Node.js built-ins + the Electron peer runtime

**Critical (runtime, no npm install needed — Node.js built-ins only):**
- `child_process` (`spawn`, `execFile`, `spawnSync`, `execFileSync`) — used in `stubs/@ant/claude-swift/js/index.js` and `stubs/cowork/process_manager.js` to spawn the Claude Code CLI
- `fs`, `path`, `os`, `crypto`, `events` — Node.js stdlib used across all stubs
- `electron` (runtime peer) — `ipcMain`, `BrowserWindow`, `app`, `systemPreferences`, `net` used in `stubs/@ant/claude-native/index.js`, `stubs/frame-fix/frame-fix-wrapper.js`, `stubs/cowork/ipc_overrides.js`

**Infrastructure:**
- `@electron/asar` — repack tool invoked by `launch.sh` (`asar pack linux-app-extracted "$ASAR_FILE"`)
- `ws` ^8.18.0 (in `linux-app-extracted/package.json` `dependencies`) — WebSocket client used internally by the upstream Electron app
- `node-pty` 1.1.0-beta34 (optionalDependencies) — pseudo-terminal support for the upstream app

**Upstream app dependencies (not used by our stubs, present in `linux-app-extracted/package.json` — upstream version 1.1.5368):**
- `@anthropic-ai/claude-agent-sdk` 0.2.63 — Anthropic Agent SDK bundled in the upstream asar
- `@anthropic-ai/claude-agent-sdk-future` 0.2.64-dev (aliased) — pre-release Agent SDK
- `@anthropic-ai/conway-client` 0.2.0-dev — Anthropic internal client library
- `@anthropic-ai/mcpb` 2.1.2 — MCP bundle tooling
- `@anthropic-ai/sdk` ^0.70.0 — Anthropic REST API SDK
- `@modelcontextprotocol/sdk` 1.26.0 — MCP protocol SDK
- `@sentry/electron` ^7.0.0 — Error tracking (upstream app)
- `react` ^18.3.1 + `react-dom` + `react-intl` — Renderer UI framework (upstream webapp)
- `tailwindcss` ^3.4.14 — Upstream webapp CSS framework
- `vite` 6.4.1 + `@electron-forge/*` ^7.8.3 — Upstream webapp bundler / packaging toolchain
- `ssh2` ^1.16.0, `winston` ^3.17.0, `zod` ^3.25.64 — Upstream app runtime libraries

## Configuration

**Environment:**
- No `.env` files present in the repository
- Configuration is set via environment variables at launch time (see `launch.sh`)
- Key runtime env vars:
  - `CLAUDE_LOG_DIR` — log output directory (default: `$XDG_STATE_HOME/claude-cowork/logs`)
  - `CLAUDE_CODE_PATH` — override path to Claude Code CLI binary
  - `CLAUDE_COWORK_DEBUG=1` — enable debug mode
  - `CLAUDE_COWORK_TRACE_IO=1` — trace stdout/stderr I/O
  - `CLAUDE_COWORK_VERBOSE=1` — verbose logging
  - `CLAUDE_COWORK_IPC_TAP=1` — log all EIPC channel registrations
  - `CLAUDE_COWORK_SESSIONS_API_AUTH_TOKEN` — override Sessions API auth token
  - `CLAUDE_COWORK_SESSIONS_API_BASE_URL` — override Sessions API base URL
  - `ELECTRON_OZONE_PLATFORM_HINT=wayland` — set automatically on Wayland sessions
  - `ELECTRON_ENABLE_LOGGING=1` — set by `launch.sh`
  - `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_STATE_HOME` — XDG Base Dir spec; all used in `stubs/cowork/dirs.js`

**Build:**
- `mise.toml` — pins Node.js toolchain (`node = "24"`)
- `launch.sh` — primary launcher; applies sed patches to `linux-app-extracted/`, repacks `app.asar`, then invokes `electron`
- `install.sh` — full install script; applies all 4 patches (cowork feature gate, entry point, titlebar, resource path)
- `patches/enable-cowork.py` — Python AST script that patches the cowork feature gate in minified JS

## Platform Requirements

**Development:**
- Linux x86_64 (sole supported architecture per `PKGBUILD`)
- Electron (system package or via AppImage in `squashfs-root/`)
- Node.js 24 (mise) / >=22.0.0 minimum
- Python (for `patches/enable-cowork.py` patch)
- `p7zip`, `curl` — DMG extraction (`PKGBUILD` makedepends)
- Optional: `xdg-utils`, `gnome-keyring` or `kwallet` (SecretService D-Bus), `bubblewrap`

**Production:**
- Target: Arch Linux (PKGBUILD provided); also works on any Linux distribution with Electron installed
- Distributed as a PKGBUILD for AUR or run directly via `launch.sh`
- Credential storage: freedesktop SecretService D-Bus interface (gnome-keyring/KeePassXC/KDE Wallet); falls back to `--password-store=basic` if unavailable

---

*Stack analysis: 2026-06-24*
