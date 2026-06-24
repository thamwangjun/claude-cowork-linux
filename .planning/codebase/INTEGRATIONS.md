# External Integrations

**Analysis Date:** 2026-06-24

## APIs & External Services

**Anthropic API:**
- `api.anthropic.com` — Claude Code CLI communicates directly with this endpoint; our stub does not call it directly
  - SDK/Client: Claude Code CLI binary (`~/.local/bin/claude`) handles all API calls natively
  - Auth: `CLAUDE_CODE_OAUTH_TOKEN` env var (passed to CLI at spawn time via `stubs/@ant/claude-swift/js/index.js`)
  - API version header: `2023-06-01` (declared in `stubs/cowork/sessions_api.js`)
  - Beta header: `oauth-2025-04-20,ccr-byoc-2025-07-29` (declared in `stubs/cowork/sessions_api.js`)
  - Default base URL constant: `https://api.anthropic.com` in `stubs/cowork/sessions_api.js`; overrideable via `CLAUDE_COWORK_SESSIONS_API_BASE_URL`

**Claude Sessions API (Remote Sessions):**
- `https://api.anthropic.com` — Sessions API for remote Claude Code sessions
  - SDK/Client: `curl` invoked via `execFileSync` in `stubs/cowork/sessions_api.js` (no npm HTTP client)
  - Auth: Bearer token from `CLAUDE_COWORK_SESSIONS_API_AUTH_TOKEN` or `CLAUDE_CODE_OAUTH_TOKEN`
  - Timeout: 2s connect, 5s max (constants in `stubs/cowork/sessions_api.js`)

**Homebrew Cask API:**
- `https://formulae.brew.sh/api/cask/claude.json` — used by `fetch-dmg.js` to discover the latest Claude Desktop DMG download URL
  - SDK/Client: Node.js built-in `https` module (no npm deps)
  - Auth: None (public API)
  - Used at: install/update time, not at runtime (also invoked by `PKGBUILD` to resolve the package version)

**claude.ai webapp:**
- Loaded in Electron's BrowserWindow — serves the Claude chat UI rendered by the renderer process
  - Auth: Browser session cookies managed by the Electron renderer; OAuth token exchange happens in the webapp
  - No direct calls from our stub code

**auth.anthropic.com:**
- OAuth callback URL — the stub's `openUrl` handler in `stubs/@ant/claude-native/index.js` validates that opened URLs belong to `https://claude.ai` or `https://auth.anthropic.com` before calling `xdg-open`
  - The OAuth flow itself is handled entirely by the upstream Electron app (unmodified Claude Desktop, upstream version 1.1.5368)

## Data Storage

**Databases:**
- None — no SQL or NoSQL database used by the stub layer

**File Storage (local filesystem):**
- Session metadata JSON files: `~/.config/Claude/local-agent-mode-sessions/sessions/<session-name>.json` — written/read by `stubs/cowork/session_store.js`
- Session symlink tree: `~/.config/Claude/local-agent-mode-sessions/sessions/<session-name>/mnt/` — created by `stubs/@ant/claude-swift/js/index.js` `createMountSymlinks()`
- Transcript JSONL files: `~/.config/Claude/local-agent-mode-sessions/<userId>/<orgId>/<sessionId>/.claude/projects/<hash>/<ccId>.jsonl` — written by Claude Code CLI, read by upstream asar
- File registry data: `~/.local/share/claude-cowork/sessions/<sessionId>/` — managed by `stubs/cowork/file_registry.js`
- Logs: `~/.local/state/claude-cowork/logs/` — written by all stubs; primary log: `claude-swift-trace.log`
- Asar cache: `.asar-cache/app.asar` — repacked by `launch.sh` before each launch

**Caching:**
- `.asar-cache/app.asar` — local file cache for the repacked app; `launch.sh` skips repacking when no files in `linux-app-extracted/` are newer than the cached asar

## Authentication & Identity

**Auth Provider:**
- Anthropic OAuth (managed by upstream Claude Desktop Electron app)
  - Implementation: The webapp (claude.ai loaded in BrowserWindow) performs the OAuth token exchange via browser session cookies. Our stub never reads, stores, or forwards the OAuth token except as passed by the upstream asar via `vm.spawn()` env vars.
  - Token delivery: Upstream asar passes `CLAUDE_CODE_OAUTH_TOKEN=<token>` in `envVars` to `vm.spawn()`; the stub's `filterEnv()` in `stubs/@ant/claude-swift/js/index.js` includes it in the CLI spawn environment via the allowlist.
  - Token storage at rest: Encrypted via Electron's `safeStorage` API (uses gnome-keyring or kwallet via freedesktop SecretService D-Bus on Linux)
  - `addApprovedOauthToken()` on the VM stub is an intentional no-op — tokens are never stored by our code

**Credential Security:**
- `stubs/cowork/credential_classifier.js` — pattern-based credential detection; used by `redactCredentials()` before any credential-adjacent strings are logged
- `BLOCKED_ENV_KEY_PATTERN` in `stubs/@ant/claude-swift/js/index.js` — blocks `oauth_token`, `bearer_token`, `session_cookie`, `ANTHROPIC_AUTH_TOKEN` from leaking into child process environment via `additionalEnv`
- `stubs/cowork/env_filter.js` — environment allowlist enforcement for spawned processes
- Auth values are never logged unredacted — all logging goes through `redactForLogs()` which calls `redactCredentials()`

## Monitoring & Observability

**Error Tracking:**
- `@sentry/electron` ^7.0.0 — present in upstream Claude Desktop (`linux-app-extracted/package.json`) but used by Anthropic's code, not our stubs

**Logs:**
- Structured trace log: `~/.local/state/claude-cowork/logs/claude-swift-trace.log` — written by `stubs/@ant/claude-swift/js/index.js` `trace()` function; append-only, mode 0600
- Native stub trace log: `~/.local/state/claude-cowork/logs/claude-native-trace.log` — written when `CLAUDE_NATIVE_TRACE=1`
- EPIPE suppression log: `$CLAUDE_LOG_DIR/epipe-suppressed.log`
- All stdout from Electron process — captured by running `./launch.sh 2>&1 | tee ~/cowork-full-log.txt`
- Log prefixes by component:
  - `[TRACE]` — Swift stub trace
  - `[claude-swift]` — Swift stub console.log
  - `[Cowork]` / `[ipc-setup]` — `ipc-handler-setup.js`
  - `[cowork]` — `stubs/cowork/` modules
  - `[claude-native-stub]` — `stubs/@ant/claude-native/index.js`

## CI/CD & Deployment

**Hosting:**
- Arch Linux AUR — `PKGBUILD` at repo root; package name `claude-cowork-linux`
- Direct install: `install.sh` for non-AUR Linux systems
- Direct launch: `launch.sh` for development/testing

**CI Pipeline:**
- Not detected — no `.github/workflows/`, `Jenkinsfile`, or other CI configuration present
- Docker test environment: `tests/Dockerfile.test` — for isolated test runs

## Environment Configuration

**Required env vars (set at runtime by `launch.sh`):**
- `CLAUDE_LOG_DIR` — log directory path
- `ELECTRON_ENABLE_LOGGING=1` — enables Electron console output
- `ELECTRON_OZONE_PLATFORM_HINT=wayland` — set automatically when `$WAYLAND_DISPLAY` or `$XDG_SESSION_TYPE=wayland`

**Optional env vars (user-configurable):**
- `CLAUDE_CODE_PATH` — override Claude Code CLI binary location (default: searches `~/.local/bin/claude`, `~/.npm-global/bin/claude`, `/usr/local/bin/claude`, `/usr/bin/claude`)
- `CLAUDE_COWORK_DEBUG=1` — debug mode in Swift stub
- `CLAUDE_COWORK_TRACE_IO=1` — trace subprocess I/O
- `CLAUDE_COWORK_VERBOSE=1` — verbose logging
- `CLAUDE_COWORK_IPC_TAP=1` — log EIPC channel registrations
- `CLAUDE_COWORK_SESSIONS_API_AUTH_TOKEN` — override Sessions API bearer token
- `CLAUDE_COWORK_SESSIONS_API_BASE_URL` — override Sessions API base URL
- `CLAUDE_CODE_OAUTH_TOKEN` — fallback auth token for Sessions API (normally set by upstream asar at spawn time)
- `CLAUDE_CODE_WEBSOCKET_AUTH_FILE_DESCRIPTOR` — FD for WebSocket auth file
- `CLAUDE_CODE_ORGANIZATION_UUID` — organization UUID for Sessions API
- `CLAUDE_DEVTOOLS=1` — opens Electron DevTools and saves webapp assets

**Secrets location:**
- OAuth tokens: encrypted via Electron `safeStorage` (gnome-keyring/KeePassXC/KDE Wallet via D-Bus SecretService)
- No `.env` files in the repository
- No credential files in the repository

## System Integrations (Linux-Specific)

**D-Bus / XDG Desktop Portal:**
- `gdbus` CLI tool — used in `stubs/cowork/portal_shortcuts.js` to register global keyboard shortcuts via `org.freedesktop.portal.GlobalShortcuts` D-Bus interface
- `dbus-send` — used in `launch.sh` to detect whether `org.freedesktop.secrets` D-Bus name is active (determines password store backend)
- SecretService (`org.freedesktop.secrets`) — Electron's `safeStorage` uses this for credential encryption

**xdg-open:**
- Used in `stubs/@ant/claude-native/index.js` and `stubs/@ant/claude-swift/js/index.js` to open URLs in the system browser and files/directories in the system file manager
- URL allowlist enforced before calling: only `https://claude.ai` and `https://auth.anthropic.com` origins pass validation

**Filesystem Symlinks:**
- `/sessions/` root symlink → `~/.config/Claude/local-agent-mode-sessions/sessions/` — set up at install time, required for VM path translation in `stubs/@ant/claude-swift/js/index.js`

## Webhooks & Callbacks

**Incoming:**
- None detected — no HTTP server or webhook endpoint in the stub layer

**Outgoing:**
- None from our code — the Claude Code CLI makes outbound calls to `api.anthropic.com` independently

---

*Integration audit: 2026-06-24*
