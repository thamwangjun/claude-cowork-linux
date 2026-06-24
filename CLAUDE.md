# Claude Cowork Linux

Reverse-engineered Linux port of Claude Desktop's Cowork (Local Agent Mode).
Replaces macOS VM + Swift addon with direct process spawning on Linux.

## Architecture Overview

```
                        ┌─────────────────────────────────┐
                        │     Claude Desktop (Electron)    │
                        │         app.asar (minified)      │
                        └──────────────┬──────────────────┘
                                       │
                       ┌───────────────┴───────────────────┐
                       │                                   │
            ┌──────────▼──────────┐             ┌──────────▼──────────┐
            │  ipc-handler-setup  │             │ Swift Stub (index.js)│
            │  (IPC handlers,     │             │ stubs/@ant/claude-   │
            │   session state)    │             │ swift/js/index.js    │
            └──────────┬──────────┘             └──────────┬──────────┘
                       │                                   │
            ┌──────────▼──────────┐             ┌──────────▼──────────┐
            │  stubs/cowork/      │             │   vm.spawn() / kill  │
            │  (26 orchestration  │             │   filterEnv()        │
            │   + security-rail   │             │   path translation   │
            │   modules: IPC tap, │             └──────────┬──────────┘
            │   session store,    │                        │
            │   Phase 1-7 rails)  │             ┌──────────▼──────────┐
                                                │   Claude Code CLI   │
                                                │  (~/.local/bin/     │
                                                │        claude)      │
                                                └─────────────────────┘
```

**Critical**: The asar's own `LocalAgentModeSessionManager` drives the spawn lifecycle.
It calls `vm.spawn()` on the Swift stub directly. The stubs/cowork/ modules provide
supporting orchestration (EIPC discovery, session persistence, process management).

## Current Status

- Regular Claude chat: WORKING
- Cowork (Local Agent Mode): WORKING (auth fixed 2026-02-13)
- Session persistence between restarts: IMPLEMENTED (env var path fix 2026-02-13)
- Resource path patching: IMPLEMENTED (regex-based, survives minifier changes as of 2026-03-06)

## Phase 1 empirical findings (macOS gate)

Recorded 2026-06-24 by the Phase 01 validation-first gate (plan 01-01) on a real
macOS host (darwin 25.5.0, arm64). These constants unblock the downstream macOS-port
plans (dirs.js, install pipeline) and are first-party verified, not assumed.

- **D-06.1 launch gate: GO.** A fuse-flipped + repacked + re-signed (ad-hoc `codesign
  --sign -`) + de-quarantined (`xattr -dr com.apple.quarantine`) copy of Claude.app at
  `~/Applications/Claude.app` launches cleanly under the hardened runtime — confirmed by
  the developer via both `open -a` AND Spotlight/Dock, with no "Claude is damaged" dialog
  and no immediate crash. **The bundle-patching strategy is VIABLE; the D-07 fallback
  (separately-installed electron binary loading our asar) is NOT needed.** The official
  `/Applications/Claude.app` was never written to (D-01).
- **PATH-03 session-dir literal: `local-agent-mode-sessions`** (kebab-case). This is the
  on-disk LocalAgentMode session root the macOS asar constructs
  (`join(app.getPath("userData"), "local-agent-mode-sessions")`), and it MATCHES the
  existing Linux `dirs.js:105` constant — no change to that literal for the macOS branch.
  The PascalCase `LocalAgentModeSessions` (527 hits) is the IPC handler namespace, not a
  path; `claude-code-sessions` is a separate Claude Code scheduled-tasks tree.
- **@electron/fuses pinned `^2.1.2`** (NOT the stale `^1.8.0`). Enum surface re-confirmed
  on the installed 2.1.2: `FuseVersion.V1 = 1`,
  `FuseV1Options.EnableEmbeddedAsarIntegrityValidation = 4`,
  `FuseV1Options.OnlyLoadAppFromAsar = 5`. Both fuses are flipped DISABLED to allow a
  repacked asar under the hardened runtime.
- **enable-cowork.py dry-run: MATCHES / PATCHES (not a no-op).** Against the current macOS
  `index.js`, the platform-gate function is minified to `qEr()`; the regex fallback matched
  it and rewrote it to return `{status:"supported"}`, plus rewrote `getHostPlatform()` to
  return `"darwin-x64"`. KEEP the `enable-cowork.py` step in the macOS install pipeline, and
  re-verify the matched gate-function name on each Claude Desktop update.

## Key Files

| File | Purpose | Modified by us? |
|------|---------|-----------------|
| `stubs/@ant/claude-swift/js/index.js` | **THE** critical stub. Replaces macOS Swift VM addon. Handles `vm.spawn()`, `filterEnv()`, path translation, mount symlinks, process I/O | YES -- primary |
| `stubs/@ant/claude-native/index.js` | Auth (xdg-open), keyboard constants, platform helpers | YES -- primary |
| `stubs/cowork/session_orchestrator.js` | Session lifecycle: start, stop, message routing, transcript coordination | YES -- primary |
| `stubs/cowork/ipc_tap.js` | EIPC channel prefix auto-discovery from runtime handler registration | YES -- primary |
| `stubs/cowork/asar_adapter.js` | Asar file operations with path traversal protection | YES -- primary |
| `stubs/cowork/dirs.js` | XDG Base Directory paths, macOS-to-XDG path aliasing | YES -- primary |
| `stubs/cowork/process_manager.js` | Process spawning with argument arrays, lifecycle management | YES -- primary |
| `stubs/cowork/session_store.js` | Session persistence (sessions.json), hydration | YES -- primary |
| `stubs/cowork/credential_classifier.js` | Credential detection patterns for token filtering, log redaction | YES -- security |
| `stubs/cowork/env_filter.js` | Spawn env allowlist (`ENV_ALLOWLIST`/`ADDITIONAL_ENV_ALLOWLIST`), extracted from Swift stub | YES -- security |
| `stubs/cowork/sessions_api.js` | Sessions API with CRLF guards, FD bounds checking | YES -- security |
| `stubs/cowork/auto_permissions_cap.js` | Phase 2 rail: TTL cap on auto-permissions / bypass-permissions toggles | YES -- security |
| `stubs/cowork/mount_root_bound.js` | Phase 3 rail: refuses overly-broad mount roots (`isMountRootTooBroad`) | YES -- security |
| `stubs/cowork/bridge_canary.js` | Phase 4 rail: alarms on unseen bridge channel suffixes at registration | YES -- security |
| `stubs/cowork/tool_preflight_policy.js` | Phase 5 rail: per-tool auto-approval eligibility predicate | YES -- security |
| `stubs/cowork/scheduled_task_gate.js` | Phase 6 rail: gates scheduled-task auto-approval | YES -- security |
| `stubs/cowork/startup_check.js` | Phase 7 rail: startup self-test that load-bearing rails are wired | YES -- security |
| `stubs/frame-fix/frame-fix-wrapper.js` | Early bootstrap: TMPDIR fix, platform spoofing, graceful shutdown | YES -- primary |
| `launch.sh` | Launch script: password-store detection, Wayland/Ozone flags, Code tab binary fixup, asar repacking | YES |
| `fetch-dmg.js` | Auto-download Claude DMG via Node.js (replaces Python/rnet) | YES |

## Patch Application Workflow

The project applies 4 patches to make Claude Desktop work on Linux:

### 1. Cowork Feature Gate (`patches/enable-cowork.py`)
- **What**: Replaces platform-gate function to return `{status: "supported"}` unconditionally
- **Why**: Enables Cowork feature for Linux (normally macOS-only)
- **How**: Python AST parser finds and replaces minified function (auto-detects function name)
- **When**: Applied by `install.sh` at install time, re-applied by `test-launch.sh` if missing

### 2. Entry Point Fix (sed on `package.json`)
- **What**: Changes `"main"` from `".vite/build/index.pre.js"` to `"frame-fix-entry.js"`
- **Why**: Loads frame-fix-wrapper before asar's main code (platform spoofing, TMPDIR fix)
- **When**: Applied by both `install.sh` and `test-launch.sh`

### 3. macOS Titlebar Removal (sed on `index.js`)
- **What**: Removes `titleBarStyle:"hidden"`, `titleBarOverlay`, `trafficLightPosition` from BrowserWindow
- **Why**: macOS-specific titlebar options cause rendering issues on Linux
- **When**: Applied by both `install.sh` and `test-launch.sh`

### 4. Resource Path Patching (sed on `index.js`) — CRITICAL
- **What**: Replaces `app.isPackaged?process.resourcesPath:path.resolve(...)` with just `path.resolve(...)`
- **Why**: On Linux, `process.resourcesPath` points to system electron dir (`/usr/lib/electronNN/resources/`) which doesn't contain bundled files. Causes ENOENT for i18n locale files and app icons.
- **How**: Uses regex `[A-Za-z_$][A-Za-z0-9_$]*` to match any minified variable name, making it resilient to minifier changes
- **When**: Applied by both `install.sh` and `test-launch.sh`
- **Fixed**: 2026-03-01 (initial hardcoded vars), 2026-03-06 (regex heuristics)

**Why regex matters**: Claude Desktop's minifier changes variable names between builds (`Ce` → `e`, `Je` → `Xe`, etc). Hardcoded patterns break on updates. Regex captures any valid identifier.

**Patch examples**:
```javascript
// Before (breaks on updates):
sed 's/Ce\.app\.isPackaged.../...'

// After (survives minifier):
sed -E 's/[A-Za-z_$][A-Za-z0-9_$]*\.app\.isPackaged\?process\.resourcesPath:([A-Za-z_$][A-Za-z0-9_$]*\.resolve\(...))/\1/g'
```

## Critical Path Chains

### Chain 1: Spawn → CLI Execution

```
User sends message in webapp
  → webapp calls IPC: LocalAgentModeSessions_$_sendMessage
  → asar's LocalAgentModeSessionManager handles it
  → calls vm.spawn() on Swift stub with:
      - command: /usr/local/bin/claude
      - args: [--resume <ccId>, --output-format stream-json, ...]
      - envVars: {CLAUDE_CONFIG_DIR: "/sessions/<name>/mnt/.claude", CLAUDE_CODE_OAUTH_TOKEN: <token>, ...}
      - additionalMounts: {".claude": {path: ".../.claude", mode: "rwd"}, ...}
  → Swift stub spawn():
      1. createMountSymlinks() — sets up mnt/ symlinks to host dirs
      2. resolveClaudeBinaryPath() — finds ~/.local/bin/claude
      3. Translates /sessions/ paths in ARGS → SESSIONS_BASE host paths
      4. Translates /sessions/ paths in ENVVARS → SESSIONS_BASE host paths  ← NEW FIX
      5. filterEnv() — allowlist + asar env vars merged
      6. nodeSpawn(command, args, {env, cwd})
  → Claude Code CLI runs on host, authenticates via CLAUDE_CODE_OAUTH_TOKEN
  → CLI streams JSON to stdout → stub relays via _onStdout → asar processes
```

**Where things can break**:
- If envVars aren't path-translated, `CLAUDE_CONFIG_DIR` points to wrong dir (transcripts lost)
- If `CLAUDE_CODE_OAUTH_TOKEN` is missing/corrupted, CLI gets 401
- If binary path resolution fails, spawn errors silently

### Chain 2: Path Translation & Symlink Resolution

```
FILESYSTEM LAYOUT:

/sessions/                                              ← ROOT SYMLINK (created by setup)
  → ~/.config/Claude/local-agent-mode-sessions/sessions/

~/.config/Claude/
  └── local-agent-mode-sessions/
      └── sessions/                                     ← SESSIONS_BASE (in Swift stub)
          └── <session-name>/                           ← e.g., optimistic-zealous-dirac
              └── mnt/
                  ├── .claude → ~/.config/Claude/local-agent-mode-sessions/<userId>/<orgId>/<sessionId>/.claude
                  ├── .skills → ~/.config/Claude/local-agent-mode-sessions/skills-plugin/...
                  ├── claude-cowork-linux → ~/dev/claude-cowork-linux      ← user's working dir
                  └── uploads → ~/.config/Claude/local-agent-mode-sessions/.../<sessionId>/uploads

~/.config/Claude/local-agent-mode-sessions/
  └── <userId>/
      └── <orgId>/
          └── <sessionId>/                              ← ASAR SESSION STORAGE DIR
              ├── .claude/
              │   ├── projects/                         ← WHERE ASAR LOOKS FOR TRANSCRIPTS
              │   │   └── <project-hash>/
              │   │       └── <ccId>.jsonl              ← TRANSCRIPT FILE
              │   └── plans/
              └── uploads/
```

**The critical chain**:
1. Asar sets `CLAUDE_CONFIG_DIR=/sessions/<name>/mnt/.claude` (VM-internal path)
2. Stub translates to `SESSIONS_BASE/<name>/mnt/.claude` (host path)
3. That resolves through symlink to `~/.config/Claude/local-agent-mode-sessions/.../<sessionId>/.claude`
4. CLI writes transcripts to `<that>/projects/<hash>/<ccId>.jsonl`
5. Asar's `getTranscript()` looks in `<sessionStorageDir>/<sessionId>/.claude/projects/` — same place

**If step 2 is missing** (the bug we fixed), the CLI sees `/sessions/<name>/mnt/.claude` which
resolves via the root `/sessions/` symlink to `~/.config/Claude/local-agent-mode-sessions/sessions/<name>/mnt/.claude/`.
That bypasses the per-session `.claude` mount symlink, so transcripts get written to the wrong tree and the asar finds nothing on restart.

### Chain 3: Session Persistence Across Restarts

```
SAVE PATH (during session):
  Message sent → CLI returns session_id in stream-json
    → extractConversationId() captures it
    → onConversationId callback → saves to session object
    → scheduleSave() → writes sessions.json

LOAD PATH (on restart):
  ipc-handler-setup.js startup
    → loadSessionState() reads sessions.json
    → hydrateSessionPayload() restores localAgentSessions Map
    → ensureAsarClaudeConfigDir() creates .claude/projects/ for each session
    → migrateTranscriptsForExistingSessions() symlinks old transcripts to expected dirs

  User clicks session in sidebar
    → webapp calls getTranscript(sessionId)
    → asar's LocalAgentModeSessionManager.getTranscript() looks for .jsonl on disk
    → finds file at <sessionStorageDir>/<sessionId>/.claude/projects/<hash>/<ccId>.jsonl
    → parses and returns transcript → messages appear in UI

  User sends message
    → sendMessage IPC → asar calls vm.spawn() with --resume <ccId>
    → CLI resumes from its own transcript → conversation continues
```

### Chain 4: Auth Flow

```
Launch → Electron loads claude.ai in BrowserWindow
  → User logs in via webapp (or session cookie exists)
  → Asar performs OAuth token exchange
  → Token stored via safeStorage (encrypted, gnome-keyring on Linux)

Send message:
  → Asar retrieves token from safeStorage
  → Passes as envVar: CLAUDE_CODE_OAUTH_TOKEN=<token>
  → Stub's filterEnv() merges into spawn env
  → CLI handles internally via its OAuth code path
  → CLI calls api.anthropic.com with proper auth headers
```

**DO NOT** inject `ANTHROPIC_AUTH_TOKEN` — it bypasses the CLI's OAuth handler and causes 401.
See "Critical: Auth Flow" section below for full details.

### Chain 5: IPC Handler Registration (EIPC)

```
Asar registers handlers via ipcMain.handle():
  → ipc-handler-setup.js intercepts via patched _invokeHandlers.set
  → Registers our handler instead of (or alongside) the asar's
  → Handler format: $eipc_message$_<uuid>_$_<namespace>_$_<handlerName>
  → Namespaces: claude.web, claude.hybrid, claude.settings
  → Each handler registered for all 3 namespaces

Key handlers we intercept:
  LocalAgentModeSessions_$_start       → create session, spawn CLI
  LocalAgentModeSessions_$_sendMessage → send user message to CLI
  LocalAgentModeSessions_$_stop        → kill CLI process
  LocalAgentModeSessions_$_getSession  → return session metadata
  LocalAgentModeSessions_$_getAll      → return all sessions
  LocalAgentModeSessions_$_getTranscript → return conversation history
  AppFeatures_$_getSupportedFeatures   → enable cowork feature flag
  ClaudeVM_$_*                         → stub out VM operations
  ClaudeCode_$_prepare/getStatus       → stub out CLI preparation
```

## Critical: Auth Flow (DO NOT CHANGE)

The auth flow is fragile. The following behavior is correct and intentional:

1. The asar performs OAuth token exchange using session cookies from claude.ai
2. The asar passes env vars to the CLI via `vm.spawn()`:
   - `CLAUDE_CODE_OAUTH_TOKEN=<token>` -- the real auth token
   - `ANTHROPIC_API_KEY=""` -- intentionally empty
   - `ANTHROPIC_BASE_URL=https://api.anthropic.com`
3. Our stub's `filterEnv()` merges these into the spawned process env
4. The CLI handles `CLAUDE_CODE_OAUTH_TOKEN` through its own internal OAuth code path

### DO NOT:
- Inject `ANTHROPIC_AUTH_TOKEN` from the OAuth token. This bypasses the CLI's
  OAuth handling and sends the token as a raw Bearer header, which the API
  rejects with 401: "OAuth authentication is currently not supported."
- Store the token from `addApprovedOauthToken()`. On macOS the VM's MITM proxy
  uses it; on Linux we don't need it because the asar already passes
  `CLAUDE_CODE_OAUTH_TOKEN` in the spawn env vars.
- Override or delete `CLAUDE_CODE_OAUTH_TOKEN` from the env vars.
- Set `ANTHROPIC_API_KEY` to the OAuth token (different token type).

### Why macOS is different:
On macOS, the CLI runs inside a VM with a MITM proxy that intercepts ALL
outbound HTTPS. The proxy transforms auth headers before forwarding to the API.
On Linux there is no VM or proxy -- the CLI talks directly to api.anthropic.com
and must authenticate via its own `CLAUDE_CODE_OAUTH_TOKEN` code path.

### macOS asar confirms CLAUDE_CODE_OAUTH_TOKEN in vm.spawn() env (Phase 1 gate, PROC-02)

Empirically verified 2026-06-24 against the live macOS `app.asar`: the macOS asar's
`LocalAgentModeSessionManager` assembles `CLAUDE_CODE_OAUTH_TOKEN` into the `vm.spawn()`
env-var object — **PRESENT**, the same mechanism Linux relies on. The token appears as an
env-var KEY at `index.js:529` (the VM spawn site carrying `additionalMounts`), co-located
with `USE_LOCAL_OAUTH` and `USE_STAGING_OAUTH`; the `LocalAgentModeSessionManager` class
body is at `index.js:3048`. The token VALUE was never read or printed during inspection
(auth invariant). This is a strong de-risk for Phase 2 auth: the macOS port can pass the
token through the same `CLAUDE_CODE_OAUTH_TOKEN` env-var path as Linux, with no
`ANTHROPIC_AUTH_TOKEN` injection.

## Debugging Guide

### Log sources

| Log prefix | Source | Where |
|------------|--------|-------|
| `[TRACE]` | Swift stub `trace()` | `~/.local/state/claude-cowork/logs/claude-swift-trace.log` |
| `[claude-swift]` | Swift stub `console.log()` | stdout (captured by launch.sh) |
| `[Cowork]` | ipc-handler-setup.js | stdout |
| `[ipc-setup]` | ipc-handler-setup.js | stdout |
| `[cowork]` | stubs/cowork/ modules | stdout |
| `[MAIN_LOG]` | Asar's main process logger | stdout |
| `[COWORK_VM]` | Asar's VM manager | stdout |
| `[CONSOLE:N]` | Chromium renderer (webapp) | stdout (line N in source) |

### Common issues and what to grep for

**"Projects directory not found"** → asar can't find `<sessionDir>/.claude/projects/`.
Fix: `ensureAsarClaudeConfigDir()` in `ipc-handler-setup.js` creates it.

**"Session file not found for <uuid>"** → asar's `LocalSessionManager.getTranscript()`
(NOT `LocalAgentModeSessions`) can't find the .jsonl in `~/.claude/projects/`.
This is the regular LocalSessions manager, not the Cowork one. Cosmetic for our use case.

**"conversation_uuid: Input should be a valid UUID...found 'l'"** → webapp tries to
use `local_<uuid>` as an API parameter. Cosmetic — local sessions use IPC, not the API.

**401 auth errors** → likely ANTHROPIC_AUTH_TOKEN injection. Check filterEnv() hasn't been
modified to inject auth headers. See "Critical: Auth Flow" above.

**Empty transcript after restart** → `CLAUDE_CONFIG_DIR` path mismatch. Check:
1. `grep "Translated envVar CLAUDE_CONFIG_DIR" ~/.local/state/claude-cowork/logs/claude-swift-trace.log`
2. The translated path should go through SESSIONS_BASE, not through /sessions/ symlink
3. The .claude symlink in mnt/ should resolve to the asar session storage dir
4. The .jsonl file should exist at `~/.config/Claude/local-agent-mode-sessions/.../<sessionId>/.claude/projects/<hash>/<ccId>.jsonl`

**SDK bridge initialized but never used** → Expected. The asar drives spawning via vm.spawn().
The bridge is dead code for spawn but kept for state management.

**ENOENT: no such file or directory '/usr/lib/electronNN/resources/en-US.json'** → Resource path
patch wasn't applied. The app is looking for locale files in system electron dir instead of inside
the asar. Run `./install.sh` to reapply patches, or check `test-launch.sh` applied them before packing.

### Verifying transcript path chain

```bash
# 1. Check what CLAUDE_CONFIG_DIR is set to (from trace log)
grep "Translated envVar CLAUDE_CONFIG_DIR" ~/.local/state/claude-cowork/logs/claude-swift-trace.log

# 2. Check where the .claude symlink points
readlink ~/.config/Claude/local-agent-mode-sessions/sessions/<session-name>/mnt/.claude

# 3. Check if transcripts exist at the asar-expected location
find ~/.config/Claude/local-agent-mode-sessions/ -name "*.jsonl" -path "*projects*"

# 4. Check if transcripts were written under the raw session tree instead of the mounted config dir
find ~/.config/Claude/local-agent-mode-sessions/sessions/ -name "*.jsonl" -path "*projects*"

# 5. Check sessions.json for ccConversationId
python3 -c "import json; d=json.load(open('$HOME/.config/Claude/LocalAgentModeSessions/sessions.json')); [print(s.get('sessionId','?'), s.get('ccConversationId','MISSING')) for s in d.get('sessions',[])]"
```

## Local Additions (not upstream)

### Global Config Symlinks (`symlinkGlobalConfig`)
Cowork sessions use `CLAUDE_CONFIG_DIR` pointing to a per-session `.claude` dir,
so the CLI can't find the user's global skills, commands, hooks, settings, or CLAUDE.md.
On each spawn, `symlinkGlobalConfig()` in `session_orchestrator.js` selectively symlinks
read-mostly global config from `~/.claude/` into the session dir while keeping
session-specific dirs (projects, plans, backups) local for transcript isolation.

Symlinked: `commands/`, `skills/`, `agents/`, `hooks/`, `plugins/`, `CLAUDE.md`,
`settings.json`, `settings.local.json`.

### Security Rails (Phase 1–7 guards)
A set of independent, mostly opt-in guards layer over the spawn and IPC boundaries
to constrain auto-approval and dangerous operations. Each is a pure predicate or
small factory closure wired in at the wrapper boundary (`frame-fix-wrapper.js`),
with a dedicated `*.test.cjs`:

- `auto_permissions_cap.js` — TTL cap so `autoPermissionsModeEnabled` /
  `bypassPermissionsModeEnabled` toggles auto-expire (`createAutoPermissionsCap`, `DEFAULT_CAP_MS`)
- `mount_root_bound.js` — refuses overly-broad mount roots that defeat the sandbox bound (`isMountRootTooBroad`)
- `bridge_canary.js` — fires when a previously-unseen bridge channel suffix appears (regression alarm for upstream bridge changes)
- `tool_preflight_policy.js` — predicate deciding whether a tool invocation is eligible for auto-approval when the toggle is on
- `scheduled_task_gate.js` — independently gates `shouldAutoApprovePermission` for scheduled tasks
- `startup_check.js` — runs once per `app.whenReady()`, confirms the load-bearing rails are present, logs a JSON line to `cowork-startup.log` (`runStartupCheck`, `defaultLogPath`)

Anything failing a predicate falls back to a normal permission prompt.

### PKGBUILD Locale Fix
The app reads locale files (`en-US.json`, etc.) from `process.resourcesPath` at startup,
which resolves to the system electron's resources dir -- not inside the asar. The PKGBUILD
installs these JSON files to the electron resources directory.

## Known Issues

- The `conversation_uuid` validation error in React Query logs is cosmetic (see Chain 3).
- The asar's built-in `localAgentModeSessionManager` has its own session storage
  (`~/.config/Claude/local-agent-mode-sessions/<user-id>/<org-id>/`) that is independent
  of our `sessions.json`. Our IPC handlers intercept all eipc calls so the asar's storage
  is bypassed, but any main-process code that queries the manager directly won't find
  our sessions.
- `ipc-handler-setup.js` is an untracked build artifact from asar extraction. It is the
  primary IPC handler — edit it directly in `linux-app-extracted/`, then repack via `launch.sh`.

## Build / Test

```bash
# Run all tests (29 test files)
node --test tests/node/current-path/*.test.cjs

# Launch cowork
./launch.sh

# Full log capture
./launch.sh 2>&1 | tee ~/cowork-full-log.txt

# Verify transcript path is correct after a session
grep "Translated envVar CLAUDE_CONFIG_DIR" ~/.local/state/claude-cowork/logs/claude-swift-trace.log
```

## Code Style Notes

- Use `trace()` for debug logging (writes to claude-swift-trace.log)
- Auth-related env var values must NEVER be logged unredacted (use `redactForLogs()`)
- Security: all spawned commands use `execFile`/`spawn` with argument arrays, never string interpolation
- Paths under `SESSIONS_BASE` are validated with `isPathSafe()` to prevent traversal

## Historical Bugs (for context)

1. **Auth 401** (2026-02-13): Injecting `ANTHROPIC_AUTH_TOKEN` into spawn env caused the API
   to reject with "OAuth authentication not supported." Fix: removed the injection, let the
   CLI use `CLAUDE_CODE_OAUTH_TOKEN` natively.

2. **Projects directory not found** (2026-02-13): `.claude/projects/` didn't exist in session
   storage dirs. Fix: `ensureAsarClaudeConfigDir()` in `ipc-handler-setup.js` creates it proactively.

3. **Transcript path mismatch** (2026-02-13): `CLAUDE_CONFIG_DIR` env var contained a VM-internal
   path (`/sessions/...`) that resolved via the root `/sessions/` symlink to `~/.local/share/...`
   instead of the asar-expected `~/.config/Claude/...` path. Fix: translate `/sessions/` paths
   in envVars (not just args) in the Swift stub's `spawn()`, so the path goes through SESSIONS_BASE
   and follows the `.claude` mount symlink to the asar-expected location.

4. **Resource ENOENT errors** (2026-03-01): App used `process.resourcesPath` which points to system
   electron dir on Linux, causing ENOENT for locale files. Initial fix hardcoded minified variable
   names (`Ce`, `Je`, `Ae`) which broke when Claude Desktop updated (2026-03-06). Final fix uses
   regex to match any identifier, surviving minifier changes across versions.
