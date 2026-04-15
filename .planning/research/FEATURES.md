# Feature Landscape: macOS Native Cowork Port

**Domain:** macOS-native Electron app with JS-stub Cowork layer
**Researched:** 2026-04-15
**Overall confidence:** HIGH for path/storage requirements; MEDIUM for disclaimer binary behavior; MEDIUM for session directory naming migration

---

## Category Definitions

This document uses four categories as requested:

- **Table Stakes** — must work on macOS for Cowork to function at all
- **macOS-Specific** — behaviors unique to macOS that Linux doesn't need
- **Shared / Unchanged** — features that work identically on both platforms
- **Anti-Features** — things explicitly NOT to build

---

## Table Stakes

Features that must work for Cowork to be functional on macOS at all.

### 1. macOS-Native Config Path in `dirs.js`

**Why expected:** On macOS, Electron's `app.getPath('userData')` returns `~/Library/Application Support/Claude`, not `~/.config/Claude`. The asar constructs all session storage paths from this root. If `dirs.js` returns XDG paths on macOS, the session store writes to the wrong location and the asar's `LocalSessionManager` finds nothing.

**Required path:** `~/Library/Application Support/Claude/`
**Session base:** `~/Library/Application Support/Claude/local-agent-mode-sessions/sessions/`
**Config root:** `~/Library/Application Support/Claude/`

**Implementation requirement:** `createDirs()` in `stubs/cowork/dirs.js` must branch on `process.platform`. When `REAL_PLATFORM === 'darwin'`, replace `path.join(xdgConfigHome, 'Claude')` with `path.join(homeDir, 'Library', 'Application Support', 'Claude')`. XDG paths are irrelevant on macOS and must not be used.

**Confidence:** HIGH — confirmed by asar_adapter.js line 13 (`_legacyLocalAgentRoot`), Claude Desktop GitHub issues, and Claude Desktop official documentation.

**Source:** `stubs/cowork/asar_adapter.js` line 13 already encodes the macOS path as `_legacyLocalAgentRoot`. The `DEFAULT_FILESYSTEM_PATH_ALIASES` currently rewrites macOS paths TO XDG — on macOS native, this alias must be disabled (the macOS path IS the correct path, no rewriting needed).

---

### 2. macOS Claude Code CLI Binary Discovery

**Why expected:** The Claude Code CLI (`claude`) on macOS installs to Homebrew paths, not `~/.local/bin/`. `resolveClaudeBinaryPath()` in the Swift stub currently enumerates only Linux paths. If no valid binary is found, spawn fails silently with `return 'claude'` relying on PATH, which is unreliable in Electron's environment.

**Required candidates to add (macOS):**
- `/opt/homebrew/bin/claude` — Apple Silicon Homebrew (primary)
- `/usr/local/bin/claude` — Intel Homebrew (already in list, but labelled Linux-only)
- `/opt/homebrew/opt/node/bin/claude` — Homebrew Node bin path
- `~/.npm-global/bin/claude` — npm global install (already exists in list)
- `~/.local/share/mise/shims/claude` — mise shims (already exists, works on macOS too)
- `~/.asdf/shims/claude` — asdf shims (already exists, works on macOS too)
- `$CLAUDE_CODE_PATH` env override — already implemented

**Confidence:** HIGH — Homebrew is the dominant package manager on macOS; `/opt/homebrew` is Apple Silicon standard; `/usr/local` is Intel standard. The existing list serves Linux only.

---

### 3. Cowork Feature Gate Must Fire on macOS

**Why expected:** `enable-cowork.py` patches the platform-gate function to return `{status:"supported"}` unconditionally. This patch is applied to `index.js` inside the extracted app tree. On macOS, the app lives at `/Applications/Claude.app/Contents/Resources/app.asar`. The patch must be applied to this asar's extracted content, not to a Linux-fetched DMG.

**Implementation requirement:** `install.sh` (or a macOS equivalent entry point) must apply `enable-cowork.py` to the macOS asar's extracted `index.js`. The Python script itself is platform-neutral and works unchanged — the trigger is what needs macOS branching.

**Confidence:** HIGH — the Python script already uses regex fallback, survives minifier changes, and has no Linux-specific logic. The entry point is the gap.

---

### 4. `disclaimer` Binary Must Work on macOS

**Why expected:** On macOS, the real Claude Desktop ships `Contents/Helpers/disclaimer` — a signed Mach-O binary that wraps git invocations. The Linux port works around its absence by creating a shell script at the expected path. On macOS native, the real `disclaimer` binary IS present, but has historically been quarantined (`com.apple.quarantine` xattr), causing git operations inside Cowork to fail with exit code 128 (`Operation not permitted`).

**Critical distinction from Linux:** On Linux, `REAL_PLATFORM === 'linux'` so the code creates a fake `disclaimer` at `path.join(path.dirname(process.resourcesPath), 'Helpers', 'disclaimer')`. On macOS native, `REAL_PLATFORM === 'darwin'`, the real binary exists at `/Applications/Claude.app/Contents/Helpers/disclaimer`, and the Helpers directory is the app bundle's real `Contents/Helpers`. The Linux workaround must NOT overwrite the real binary on macOS.

**Implementation requirement:** In `frame-fix-wrapper.js`, the `disclaimer` creation block at line 546 must guard on `REAL_PLATFORM === 'linux'` (it currently has no platform guard). On macOS, skip the file creation entirely — the real binary handles it.

**If the real binary is quarantined** (a known Anthropic shipping defect per GitHub issue #30798): users may need to run `xattr -d com.apple.quarantine /Applications/Claude.app/Contents/Helpers/disclaimer` as a one-time setup step. This cannot be fixed programmatically due to macOS SIP. Document as a known macOS setup step.

**Confidence:** MEDIUM — quarantine issue confirmed in GitHub issue #30798; behavior on macOS without quarantine is inferred from existing code structure and macOS conventions.

---

### 5. Platform Spoofing: No-Op on macOS

**Why expected:** The platform spoofing in `frame-fix-wrapper.js` (`process.platform = 'darwin'`, `os.platform() = 'darwin'`) exists because the asar checks `process.platform === 'darwin'` to enable Cowork. On macOS native, `REAL_PLATFORM` IS already `'darwin'` — the spoof is a no-op but must not cause double-application or infinite recursion.

**Current code state:** The `withRealPlatform()` guard pattern already works correctly by design — when `REAL_PLATFORM === 'darwin'`, calling `get() { return _inOurCode ? REAL_PLATFORM : 'darwin'; }` returns `'darwin'` in both branches. This is safe.

**User agent spoofing:** The macOS user-agent string (`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)...`) is already appropriate for macOS native — no change needed.

**Confidence:** HIGH — code analysis confirms the guards are platform-neutral.

---

### 6. safeStorage / Keychain Works Without `--password-store` Flag

**Why expected:** On Linux, `launch.sh` passes `--password-store=gnome-libsecret` (or `basic`) to Electron to select the credential store. On macOS, Electron uses the system Keychain automatically — no CLI flag is required. Passing a Linux-specific flag to macOS Electron would be ignored or cause startup warnings.

**Implementation requirement:** The macOS launch entry point must NOT pass `--password-store` or `--enable-features=GlobalShortcutsPortal` or Wayland/Ozone flags. These are Linux-only.

**Confidence:** HIGH — Electron official docs confirm macOS uses Keychain natively; safeStorage on macOS uses Keychain Access.

---

### 7. `asar_adapter.js` Path Aliases Must Not Fire on macOS Native

**Why expected:** `DEFAULT_FILESYSTEM_PATH_ALIASES` rewrites `~/Library/Application Support/Claude/LocalAgentModeSessions` → `~/.config/Claude/local-agent-mode-sessions`. This alias was introduced specifically because the asar (written for macOS) constructs macOS paths but runs on Linux. On macOS native, the asar constructs macOS paths AND those paths are correct — rewriting them to XDG would break everything.

**Implementation requirement:** When `REAL_PLATFORM === 'darwin'`, pass an empty aliases array to `createAsarAdapter()` (or platform-conditional aliases that are genuinely needed). The current default aliases must not apply on macOS.

**Confidence:** HIGH — the alias direction in asar_adapter.js line 16-31 is explicitly "macOS path → XDG path", which is backwards for macOS native operation.

---

### 8. Session Directory Name: `local-agent-mode-sessions` vs `claude-code-sessions`

**Why expected:** Claude Desktop v1.1.4498 changed macOS session storage from `~/Library/Application Support/Claude/local-agent-mode-sessions/` to `~/Library/Application Support/Claude/claude-code-sessions/`. The JS stub writes to `claudeSessionsBase` which is derived from `claudeLocalAgentRoot`. If the macOS asar version being targeted uses the new directory name, the stub writes sessions to the old location and the asar finds nothing.

**Requirement:** Determine which directory name the targeted Claude Desktop version uses. If `claude-code-sessions`, update `claudeLocalAgentRoot` in `dirs.js` macOS branch accordingly. Note: The session transcripts inside the per-session directory are still at `<sessionDir>/<userId>/<orgId>/<sessionId>/.claude/projects/`.

**Confidence:** MEDIUM — GitHub issue #29373 confirms the migration happened in v1.1.4498, but current state of target version is unverified. Needs version-specific testing.

---

## macOS-Specific Features

Behaviors unique to macOS that Linux does not need.

### 1. Dock Convention: No Quit on Last Window Close

**What:** On macOS, closing the last window does not quit the app (dock convention — the app remains in the dock). The asar implements this with `if (isMac()) return;` in the `window-all-closed` handler. Since we spoof `darwin`, this already fires on both platforms. The Linux fix (`patchWindowClose`) forces quit on `REAL_PLATFORM === 'linux'`.

**On macOS native:** No change needed. The asar's `window-all-closed` handler correctly skips quit when `process.platform === 'darwin'`. The Linux quit-forcing code already guards on `REAL_PLATFORM === 'linux'`.

**Confidence:** HIGH — code analysis of frame-fix-wrapper.js lines 780-808 confirms the guard is already correct.

---

### 2. `open` Instead of `xdg-open` for URL/File Operations

**What:** `claude-native/index.js` uses `xdg-open` for `AuthRequest.start()` and `revealInFinder()`. On macOS, the correct command is `open`. `xdg-open` is not available on macOS by default (it is installable via MacPorts but not standard).

**Implementation requirement:** Both `execFile('xdg-open', ...)` calls must branch on `REAL_PLATFORM`:
- `darwin` → `execFile('open', [url/path], ...)`
- `linux` → `execFile('xdg-open', [url/path], ...)`

This is additive and does not break Linux.

**Confidence:** HIGH — macOS `open` command is a system-provided binary; xdg-open is not present by default. Standard cross-platform pattern confirmed by `open` npm package and Electron's `shell.openPath()` documentation.

---

### 3. `revealInFinder` Is Actually a Real Method on macOS

**What:** On Linux, `revealInFinder` is implemented using `xdg-open` as a best-effort stub. On macOS, `revealInFinder` can use `open -R <path>` to reveal the file in Finder (the `-R` flag selects the item rather than opening it). This is the native macOS expected behavior.

**Implementation requirement:** On `darwin`, use `execFile('open', ['-R', revealDir], ...)` instead of the `xdg-open` fallback.

**Confidence:** HIGH — `open -R` is a documented macOS command.

---

### 4. `getSystemTheme` Should Return Real macOS Theme

**What:** Currently `nativeStub.getSystemTheme` returns hardcoded `'dark'`. On macOS, `systemPreferences.isDarkMode()` or Electron's `nativeTheme.shouldUseDarkColors` can return the real system theme preference. If the Claude Desktop webapp respects this value for UI theming, returning `'dark'` unconditionally may be wrong for macOS users with light mode.

**Status:** LOW priority — this is cosmetic and does not affect Cowork function. But it is a correctness gap on macOS that doesn't exist on Linux (where dark is a reasonable default for the target audience).

**Confidence:** LOW — no evidence this value materially affects Cowork behavior; flagged as a correctness gap.

---

### 5. Login Item / Launch at Login Uses macOS API

**What:** On Linux, `Startup_$_isStartupOnLoginEnabled` and `Startup_$_setStartupOnLoginEnabled` are stubbed as no-ops because `app.getLoginItemSettings()` crashes on Linux. On macOS, these APIs work natively via Electron's `app.getLoginItemSettings()` and `app.setLoginItemSettings()`.

**Implementation requirement:** On macOS, remove these from the IPC override registry and let the asar's native handler run. The asar's handler uses `app.getLoginItemSettings()` directly, which works on macOS.

**Alternatively:** Keep the stubs but implement them to call Electron's APIs. The first approach (removing the override) is simpler and preserves the asar's existing behavior.

**Confidence:** MEDIUM — Electron's `app.getLoginItemSettings()` is macOS/Windows only (confirmed in Electron docs); the existing Linux override comment at ipc_overrides.js line 327 confirms the Linux-only need.

---

### 6. `--no-sandbox` Flag May Not Be Needed on macOS

**What:** `launch.sh` passes `--no-sandbox` to Electron. This is required on many Linux configurations where the Electron sandbox fails due to missing kernel namespaces. On macOS, Electron's sandbox typically works without this flag. Using `--no-sandbox` on macOS weakens the app's security posture unnecessarily.

**Implementation requirement:** The macOS launch path should not pass `--no-sandbox` unless testing confirms it is required.

**Confidence:** MEDIUM — Electron sandbox behavior varies; macOS typically does not require `--no-sandbox` but some edge cases exist. Flagged as needing validation.

---

## Shared / Unchanged Features

Features that require no changes for macOS because they work identically.

| Feature | Why Unchanged |
|---------|--------------|
| Session lifecycle (start/stop/resume/send) | All logic is in JS; no platform-specific code in session_orchestrator.js session flow |
| IPC handler intercept pattern | `ipcMain.handle()` and `webContents.ipc.handle()` patching is Electron-level, platform-neutral |
| `vm.spawn()` / `vm.kill()` / `vm.setEventCallbacks()` API contract | The asar calls these identically on all platforms; our stub matches the API |
| Stream protocol parsing (JSONL stdout) | The CLI outputs the same stream-json format regardless of host OS |
| Session persistence (sessions.json) | File format and hydration logic have no platform dependency |
| Transcript storage and retrieval | JSONL format is identical; path construction is the only platform difference (handled by dirs.js) |
| Credential filtering (filterEnv, BLOCKED_ENV_KEY_PATTERN) | `CLAUDE_CODE_OAUTH_TOKEN` passthrough is correct on both platforms per CLAUDE.md auth documentation |
| Path traversal protection (`isPathSafe`) | Pure string logic; platform-neutral |
| Global config symlinks (`symlinkGlobalConfig`) | `fs.symlinkSync` works identically on macOS; the source paths need updating but the mechanism is unchanged |
| IPC tap and logging | `~/.local/state/claude-cowork/logs` path needs macOS equivalent (use `~/Library/Logs/claude-cowork/`) but mechanism is unchanged |
| Mount symlink creation | `fs.symlinkSync` is POSIX; works on macOS |
| `enable-cowork.py` patch logic | Python script is platform-neutral; the trigger (install.sh) needs branching |
| EPIPE suppression | Process-level signal handling; platform-neutral |
| `forwardEvent` bridge patch | Electron EventEmitter patching; platform-neutral |
| EXDEV rename fallback | macOS has the same cross-filesystem EXDEV scenario (e.g., DMG → Application Support); the patch is beneficial on macOS too |
| Platform spoofing outcome | Real platform is already `darwin` on macOS; the spoof is a no-op |
| Cowork feature gate regex pattern | The Python AST approach works on any OS |
| 215+ test suite | All tests operate on JS modules without platform dependencies; run unchanged on macOS |

---

## Anti-Features

Things explicitly NOT to build for the macOS port.

| Anti-Feature | Why Avoid | What to Do Instead |
|---|---|---|
| VM compatibility layer | The entire project exists to eliminate the VM. There is no reason to reintroduce a Lima/VM layer. | Spawn CLI directly (already implemented) |
| MITM proxy for auth | On macOS native there is no VM, so there is no proxy layer. The CLI authenticates itself via `CLAUDE_CODE_OAUTH_TOKEN` passed through `filterEnv()`. | Let CLAUDE_CODE_OAUTH_TOKEN passthrough handle auth (already implemented) |
| `ANTHROPIC_AUTH_TOKEN` injection | CLAUDE.md explicitly documents this causes 401. The CLI's OAuth handler uses `CLAUDE_CODE_OAUTH_TOKEN`, not `ANTHROPIC_AUTH_TOKEN`. | Keep existing blocked-key list unchanged |
| macOS code signing / notarization pipeline | Explicitly out of scope per PROJECT.md. Distribution is a separate project. | Note as future work; don't block on it |
| Fork (separate darwin codebase) | Diverges Linux and macOS; shared test suite catches regressions; all platform differences are small and localizable. | Platform-conditional branches within the same files |
| Reinstating `legacyClaudeAppSupportRoot` as a Linux path | The comment at dirs.js line 142 correctly removed it for Linux. | Keep removed for Linux; add as primary path for macOS |
| `xdg-open` on macOS | Not installed by default on macOS. | Use `open` command on darwin |
| `--password-store` flag in macOS launch entry point | macOS Keychain is automatic; this flag is Linux-only. | Omit from macOS launch path |
| Overwriting the real `disclaimer` binary on macOS | The asar ships a real, signed binary; overwriting it breaks code signing and may trigger Gatekeeper. | Guard the disclaimer creation on `REAL_PLATFORM === 'linux'` |
| Wayland/Ozone flags on macOS | Not applicable; crashes or is ignored on macOS. | Only pass in Linux launch path |
| `GlobalShortcutsPortal` feature flag | This is a Linux/Wayland portal API; not present on macOS. | Only pass in Linux launch path |
| Dock icon badge via `setDockBadge` | Currently a no-op stub; could be implemented using Electron's `app.dock.setBadge()` on macOS. However this is cosmetic and not needed for Cowork function. | Exclude from macOS port scope |

---

## Feature Dependencies

```
macOS config path (dirs.js) → session storage → session persistence → transcript history
macOS CLI binary discovery → spawn → message routing → Cowork function
disclaimer guard (linux-only) → git operations inside sessions work correctly
asar_adapter alias disable → IPC path rewriting doesn't corrupt macOS paths
login items override removal → macOS launch-at-login settings work natively
xdg-open → open substitution → auth URL opens, revealInFinder works
```

---

## MVP Recommendation

To reach parity with Linux and have Cowork functional on macOS:

1. **`dirs.js` macOS path branch** — blocks everything; without correct paths, nothing works
2. **`asar_adapter.js` alias disable on darwin** — without this, IPC filesystem path rewrites break macOS native paths
3. **macOS CLI binary discovery** — `/opt/homebrew/bin/claude` must be in candidates; otherwise spawn fails
4. **Cowork feature gate application to macOS asar** — gate must be patched before launch
5. **`disclaimer` creation guard on `REAL_PLATFORM === 'linux'`** — without this, the real macOS disclaimer binary is overwritten, breaking git in sessions
6. **`open` command substitution for `xdg-open`** — auth and file reveal fail otherwise
7. **macOS launch entry point without Linux-only flags** — `--password-store`, Wayland flags, `--no-sandbox` must be excluded

**Defer:**
- `getSystemTheme` real value — cosmetic; does not affect Cowork
- Login items native pass-through — current stub works (just disables the feature); not a blocker
- `--no-sandbox` removal on macOS — needs validation; keeping it as a safety net is acceptable initially

---

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| macOS config path (`~/Library/Application Support/Claude`) | HIGH | Confirmed in asar_adapter.js, GitHub issues, Claude Desktop docs |
| Session directory name (`local-agent-mode-sessions` vs `claude-code-sessions`) | MEDIUM | Migration confirmed in v1.1.4498 (issue #29373); current target version unknown |
| CLI binary discovery paths (Homebrew) | HIGH | Homebrew is the standard macOS package manager; paths are well-known |
| disclaimer binary behavior on macOS | MEDIUM | Quarantine issue confirmed in GitHub #30798; real-binary presence confirmed |
| safeStorage/Keychain auto-use without flags | HIGH | Electron official docs confirm |
| Platform spoofing no-op correctness | HIGH | Code analysis; both branches return `'darwin'` |
| `xdg-open` absence on macOS | HIGH | Standard macOS knowledge; `open` is the equivalent |
| asar_adapter aliases must be disabled on macOS | HIGH | Direction of the alias is explicitly Linux-compensating |
| `--no-sandbox` flag behavior on macOS | MEDIUM | Common Electron knowledge; needs empirical validation |

---

## Gaps to Address (Phase-Specific Research Needed)

1. **Session directory naming for target Claude Desktop version**: Must determine whether the macOS target version uses `local-agent-mode-sessions` or `claude-code-sessions`. Inspect the asar's `LocalSessionManager` on the actual macOS installation before implementing `dirs.js` macOS branch.

2. **`disclaimer` quarantine mitigation**: Whether Anthropic has resolved the quarantine attribute in current macOS builds (issue #30798 was reported March 2026 and may have been patched). Test `xattr /Applications/Claude.app/Contents/Helpers/disclaimer` on the target build.

3. **`app.isPackaged` behavior on macOS**: On Linux, the resource path patch replaces `app.isPackaged ? process.resourcesPath : path.resolve(...)` because `app.isPackaged` is `false` at runtime. On macOS when running directly from `/Applications/Claude.app`, `app.isPackaged` should be `true` and `process.resourcesPath` should point to `Contents/Resources/` correctly — meaning the resource path patch may be unnecessary on macOS. Needs verification before deciding whether to apply or skip the patch.

4. **`claude-code-vm` directory on macOS**: The asar may download a macOS-native `claude` binary to `~/Library/Application Support/Claude/claude-code/`. If present, `resolveClaudeBinaryPath()` should check there first (before Homebrew paths), as it represents the asar's own canonical binary location.

---

## Sources

- `stubs/cowork/asar_adapter.js` lines 6-31 — macOS legacy path definition (source verified)
- `stubs/@ant/claude-swift/js/index.js` lines 191-247 — existing binary resolution candidates (source verified)
- `stubs/frame-fix/frame-fix-wrapper.js` lines 540-580 — disclaimer creation block (source verified)
- `stubs/@ant/claude-native/index.js` lines 110-195 — `xdg-open` usage in AuthRequest and revealInFinder (source verified)
- `stubs/cowork/ipc_overrides.js` lines 327-337, 537-546 — login items override comments (source verified)
- `.planning/PROJECT.md` — confirmed macOS asar location, out-of-scope items (source verified)
- [GitHub anthropics/claude-code #29373](https://github.com/anthropics/claude-code/issues/29373) — session directory migration `local-agent-mode-sessions` → `claude-code-sessions` in v1.1.4498 (MEDIUM confidence — single report)
- [GitHub anthropics/claude-code #30798](https://github.com/anthropics/claude-code/issues/30798) — disclaimer binary quarantine issue on macOS (MEDIUM confidence)
- [Electron safeStorage docs](https://www.electronjs.org/docs/latest/api/safe-storage) — macOS uses Keychain automatically (HIGH confidence)
- Claude Desktop official docs — `~/Library/Application Support/Claude/` as data path (HIGH confidence)
