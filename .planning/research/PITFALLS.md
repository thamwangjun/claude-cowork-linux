# Domain Pitfalls: macOS Native Port

**Domain:** Electron stub-injection port (Linux → macOS)
**Researched:** 2026-04-15
**Confidence:** MEDIUM — macOS security mechanisms verified via official docs and HackTricks analysis; some behavioral details (exact Gatekeeper trigger conditions) are LOW confidence because they vary by macOS version and require live testing to confirm.

---

## Critical Pitfalls

Mistakes that cause silent failures, full rewrites, or security blocks.

---

### Pitfall 1: macOS App Management (TCC) Blocks In-Place ASAR Modification

**What goes wrong:** On macOS Ventura (13) and later, modifying files inside `/Applications/Claude.app/` from a non-privileged process triggers the `kTCCServiceSystemPolicyAppBundles` TCC gate. The shell script or Node process that runs `asar pack` to repack `app.asar` is blocked. The failure is a permission denial, not a crash — the file write silently fails or throws EPERM, leaving the asar in an inconsistent state and the app launches with the unpatched original.

**Why it happens:** macOS Ventura introduced "App Management" as a TCC category specifically to prevent applications from modifying other application bundles. Any process that attempts to write into `/Applications/*.app/Contents/` must either have App Management permission granted by the user in System Settings, or have Full Disk Access (which implicitly grants it). A terminal-launched script run by the user typically does NOT have this permission by default on a fresh install.

**Consequences:** The install/patch workflow (`sed` on `index.js`, `asar pack`, stub file copying) silently does nothing when run as a normal user without App Management permission. The app launches the unpatched asar, the Swift addon path fires, and Cowork appears absent or crashes.

**Prevention:** Phase 1 of the macOS port must resolve the install workflow before anything else. Two viable approaches:
1. Work on a copy: extract the app to `~/Applications/Claude.app` or `~/Library/Application Support/claude-cowork/app/` and launch from there. User-writable locations are not subject to `/Applications` App Management TCC.
2. Require explicit App Management permission grant and document the step clearly in install instructions.

Do not assume the Linux approach (`sed -i` + `asar pack` in-place) works on macOS `/Applications` without first verifying App Management does not apply.

**Detection:** The install script will fail with EPERM or the patched files will show unchanged content after the script runs. Test with: `codesign -dvvv /Applications/Claude.app 2>&1 | head -5` — if the signature is intact after your patch attempt, the write was blocked.

**Phase:** Phase 1 (install/launch workflow).

**Confidence:** HIGH — TCC App Management behavior confirmed via [lapcatsoftware.com App Management article](https://lapcatsoftware.com/articles/AppManagement.html) and [Red Canary macOS bundle manipulation](https://redcanary.com/blog/mac-application-bundles).

---

### Pitfall 2: macOS Gatekeeper Re-validates Modified App Bundles

**What goes wrong:** Even when writes succeed (e.g., working on a copy outside `/Applications`), modifying the ASAR invalidates the code signature on the app bundle. On macOS, Gatekeeper performs a deep code-sign check when an application is launched for the first time. A modified app bundle with an invalid signature will be blocked from launching with an unhelpful "damaged" or "can't be opened" error dialog.

**Why it happens:** Claude Desktop is a properly signed and notarized application. The code signature covers all files in the bundle including `app.asar`. After `asar pack` replaces the archive, the signature hash is broken. macOS validates this on first launch and on re-launch after modification.

**Consequences:** The app will not launch at all. The error is shown to the user as "Claude is damaged and can't be opened" — a Gatekeeper dialog, not a JS error. No stub code ever runs.

**Prevention:** After any modification to the app bundle, re-sign with an ad-hoc signature before launching:
```bash
codesign --force --deep --sign - /path/to/Claude.app
```
Ad-hoc signing (`-`) does not require an Apple Developer account and produces a locally valid signature. It is the standard approach for running modified Electron apps on macOS. Additionally, remove the quarantine extended attribute if it was set during the copy:
```bash
xattr -rd com.apple.quarantine /path/to/Claude.app
```
Both steps must be in the launch/install script.

**Detection:** Launch the modified app from Finder. If a "damaged" dialog appears, the signature is broken. From terminal: `codesign --verify --deep --strict /path/to/Claude.app 2>&1` will show `invalid`.

**Phase:** Phase 1 (install/launch workflow) and every time the asar is repacked.

**Confidence:** HIGH — confirmed via Electron ASAR integrity documentation, [macOS distribution guide (rsms gist)](https://gist.github.com/rsms/929c9c2fec231f0cf843a1a746a416f5), and HackTricks Electron injection page.

---

### Pitfall 3: ASAR Integrity Fuse May Be Enabled in Claude Desktop

**What goes wrong:** Electron supports an `EnableEmbeddedAsarIntegrityValidation` fuse that embeds cryptographic hashes of the ASAR content into the binary at build time. If Anthropic has enabled this fuse in their Claude Desktop build, patching the ASAR at runtime (even with correct ad-hoc re-signing) will fail at the Electron level — Electron validates the ASAR against the embedded hash before any JS runs. The app will crash at startup with no JS stack trace.

**Why it happens:** The fuse stores the expected ASAR hash inside the Electron binary itself. Repacking the ASAR changes its hash. Neither ad-hoc signing nor quarantine removal can fix this — the check happens inside the Electron process before the JS engine starts.

**Consequences:** All patch-based approaches fail. The stub injection strategy is blocked at the binary level.

**Prevention:** Check whether the fuse is enabled before designing the install workflow. Use the `@electron/fuses` tool:
```bash
npx @electron/fuses read --app /Applications/Claude.app
```
or inspect the binary directly:
```bash
strings /Applications/Claude.app/Contents/MacOS/Claude | grep -i asar
```
If `EnableEmbeddedAsarIntegrityValidation` is OFF (which is the Electron default and likely for Claude Desktop given the Linux approach works), the patching strategy is viable. If ON, the approach requires a different injection vector (e.g., a wrapper launcher that sets `ELECTRON_ASAR_OVERRIDE` or Node.js flags, if any such mechanism exists for the installed fuses).

**Detection:** App crashes immediately on launch with no console output. Check fuses as above before any other debugging.

**Phase:** Phase 0 (architecture validation) — check this before writing any macOS install code.

**Confidence:** MEDIUM — fuse existence confirmed via [Electron ASAR Integrity docs](https://www.electronjs.org/docs/latest/tutorial/asar-integrity) and [Electron Fuses docs](https://www.electronjs.org/docs/latest/tutorial/fuses). Whether Anthropic enables it for Claude Desktop is LOW confidence and requires a live check on the macOS binary.

---

### Pitfall 4: Platform Spoofing Is a No-Op on macOS (Real Platform Is Already `darwin`)

**What goes wrong:** The current `frame-fix-wrapper.js` patches `process.platform` to always return `'darwin'` and `os.platform()` to return `'darwin'`. On Linux this is critical — it makes the asar believe it is on macOS. On macOS, the real platform IS already `darwin`, so the spoof has no effect on the asar's behavior. However, all the code that gates behavior behind `if (REAL_PLATFORM !== 'linux')` now stops applying. Several Linux-specific fixes become no-ops, which is correct — but the `patchBridgeForwardEvent` logic that compensates for the absent MITM proxy must still apply on macOS.

Specifically: the bridge's `forwardEvent()` filters out `result` and `stream_event` message types assuming the MITM proxy will handle them. On Linux, the wrapper patches this out. On macOS (native, no VM), the MITM proxy also does not exist — but the platform check `if (REAL_PLATFORM !== 'linux')` would skip the bridge patch entirely, meaning `result`/`stream_event` are dropped and no response appears in the UI.

**Why it happens:** The bridge patch was written with a Linux-only mental model. The comment says "On macOS the VM's MITM proxy forwards those to CCR instead." This is true for the original macOS with VM — but not for the macOS native port. The platform check must be inverted: apply the bridge patch whenever there is no MITM proxy, regardless of whether the real platform is Linux or macOS.

**Consequences:** Messages sent to the CLI produce no visible response in the Cowork UI. No error is shown. The CLI runs successfully but its output is dropped before reaching the renderer.

**Prevention:** Before Phase 2 (session communication), audit every `REAL_PLATFORM === 'linux'` and `REAL_PLATFORM !== 'linux'` branch in `frame-fix-wrapper.js` and the stubs. Replace platform checks with a semantic flag: `const NO_MITM_PROXY = true` (always true for this project on both platforms). The bridge patch at lines 78–146 of `frame-fix-wrapper.js` must execute on macOS native.

**Detection:** On macOS, sending a message to Cowork session shows "thinking" indefinitely but never delivers output. The trace log shows the CLI exiting with a successful result but nothing appears in the UI.

**Phase:** Phase 2 (session communication) — must be caught before testing the first message round-trip.

**Confidence:** HIGH — the code is directly readable. The platform conditional at line 319 and the bridge patch rationale at lines 72–76 make the failure mode deterministic.

---

### Pitfall 5: The `disclaimer` Binary Creation Writes Into the Live App Bundle (SIP-Adjacent)

**What goes wrong:** The TMPDIR setup block in `frame-fix-wrapper.js` (lines 546–576) creates a `Helpers/disclaimer` passthrough script inside the running app bundle:
```
path.join(path.dirname(process.resourcesPath), 'Helpers')
```
On Linux, `process.resourcesPath` points to the extracted app directory (writable). On macOS, `process.resourcesPath` inside a running app resolves to `/Applications/Claude.app/Contents/Resources/`. The `path.dirname` of that is `/Applications/Claude.app/Contents/`. The `Helpers/` directory it tries to create and write into is inside the signed, protected app bundle.

This will fail with EPERM (App Management TCC) or produce a Gatekeeper signature invalidation at the next launch if somehow it succeeds. Either way, git operations (which rely on `disclaimer`) will fail or the app will refuse to relaunch.

**Why it happens:** The disclaimer path was computed relative to `process.resourcesPath`, which is a different value on macOS than on Linux.

**Consequences:** Either the disclaimer creation throws at startup (caught silently by the `try/catch` at line 577 with just a `console.warn`), or git operations in Cowork fail, or the app bundle becomes invalidated on next launch.

**Prevention:** On macOS native, the `disclaimer` binary already exists in the real `Claude.app/Contents/Helpers/` bundle (it is part of the original macOS app). The shim creation block should be gated behind `if (REAL_PLATFORM === 'linux')`. On macOS, the existing disclaimer binary is the correct one — no overwrite needed. Add a `REAL_PLATFORM` check before the disclaimer creation block.

**Detection:** On macOS, `console.warn('[disclaimer] Could not create passthrough: ...')` will appear in the log at startup. More critically, subsequent launches may show a broken signature if the write succeeded.

**Phase:** Phase 1 (launch infrastructure).

**Confidence:** HIGH — the path computation is directly traceable in the code. The `process.resourcesPath` difference between platforms is a documented Electron behavior.

---

### Pitfall 6: Auth Assumption — CLI Credential Store May Not Be Pre-Populated

**What goes wrong:** The macOS port design assumes the Claude Code CLI is "pre-authenticated through its existing credential store." The PROJECT.md states: "macOS Claude Code CLI already holds credentials; symlinkGlobalConfig brings them into session scope." This assumption requires the user to have previously run `claude login` in a terminal and for the resulting credentials to live in `~/.claude/` — specifically `.claude/.credentials.json` or equivalent. If the CLI uses macOS Keychain for its credentials (rather than flat files in `~/.claude/`), symlinking `~/.claude/` into the session dir will not bring the Keychain entries into scope, and the CLI will get 401s.

**Why it happens:** The CLI's credential storage mechanism on macOS is an open question. On Linux, credentials are stored in files (or `~/.claude/` tree) and symlinking works. On macOS, native apps conventionally use Keychain. If Claude Code CLI stores OAuth tokens in Keychain, the session-scoped `CLAUDE_CONFIG_DIR` will point to a `.claude/` directory that has the symlinked structure but no matching Keychain entries — authentication silently fails.

**Consequences:** `CLAUDE_CODE_OAUTH_TOKEN` may still work if the asar provides it via `spawn()` env vars (as it does on Linux). If that flow is intact, CLI auth works regardless of credential store location. If the asar on macOS does NOT pass `CLAUDE_CODE_OAUTH_TOKEN` in the spawn env vars (because on original macOS the MITM proxy handles auth, so the token may not be included), the CLI falls back to its credential store, finds nothing in the session-scoped `.claude/`, and fails.

**Prevention:** Before writing any auth-dependent code, verify empirically: inspect the env vars passed by the asar's `vm.spawn()` call on macOS. Check whether `CLAUDE_CODE_OAUTH_TOKEN` appears. If it does, auth works the same as Linux and no additional work is needed. If it does not, a fallback is needed — either inject the token from `safeStorage` (where the asar stores the session key) or ensure the global `~/.claude/` symlink (via `symlinkGlobalConfig`) covers whichever credential file the CLI reads on macOS. Log the full spawn env vars (redacted) from the first macOS test run and compare to the Linux baseline.

**Detection:** CLI starts, exits immediately with auth error (exit code 1, stderr contains "unauthorized" or "authentication required"). Check with: `grep "CLAUDE_CODE_OAUTH_TOKEN" ~/.local/state/claude-cowork/logs/claude-swift-trace.log` — if it does not appear in the spawn env vars log, the token is missing.

**Phase:** Phase 2 (session communication) — first message send.

**Confidence:** MEDIUM — the assumption about `CLAUDE_CODE_OAUTH_TOKEN` being present on macOS is flagged as a pending decision in PROJECT.md. The Keychain concern is plausible but not verified. LOW confidence on the exact credential storage mechanism the CLI uses on macOS.

---

## Moderate Pitfalls

---

### Pitfall 7: macOS GUI Apps Launch With a Minimal PATH

**What goes wrong:** On macOS, applications launched from Finder, Dock, or LaunchServices inherit a restricted `PATH` of `/usr/bin:/bin:/usr/sbin:/sbin` — not the user's shell PATH. Homebrew installs to `/opt/homebrew/bin` (Apple Silicon) or `/usr/local/bin` (Intel). The current `resolveClaudeBinaryPath()` checks `~/.local/bin/claude`, `~/.npm-global/bin/claude`, `/usr/local/bin/claude`, and `/usr/bin/claude` — but NOT `/opt/homebrew/bin/claude`, which is where Homebrew installs the CLI on Apple Silicon Macs. The fallback `'claude'` then relies on PATH resolution, which will fail for Homebrew users launching from the Dock.

**Why it happens:** The binary discovery list was written for Linux install patterns. Apple Silicon Macs use `/opt/homebrew/bin/` but this path is absent from the candidate list.

**Prevention:** Add `/opt/homebrew/bin/claude` as the first macOS candidate in `resolveClaudeBinaryPath()`. Also consider reading `/etc/paths.d/` or `~/.claude/local_settings.json` for a user-configured path. The function already checks `process.env.CLAUDE_CODE_PATH` which is a usable override, but this requires the user to know about it.

**Detection:** Spawn fails with `ENOENT` for the `claude` command. The trace log shows "No Claude binary found at known paths, falling back to PATH lookup" followed by a spawn error.

**Phase:** Phase 1 (launch infrastructure).

**Confidence:** HIGH — confirmed via [Electron PATH issue report](https://github.com/electron/electron/issues/5626) and [Homebrew Apple Silicon discussion](https://github.com/orgs/Homebrew/discussions/938).

---

### Pitfall 8: `dirs.js` Still Returns XDG Paths on macOS (Wrong Config Root)

**What goes wrong:** `createDirs()` computes `claudeConfigRoot` as `~/.config/Claude` via the XDG fallback. On macOS, Claude Desktop stores its data in `~/Library/Application Support/Claude` (not `~/.config/Claude`). The `claudeLocalAgentRoot` (where sessions are stored), the `claudeVmBundlesDir` (where VM markers are created), and `claudeLogsDir` all derive from `claudeConfigRoot`. If these point to `~/.config/Claude` on macOS, the code creates session data in the wrong location, and the asar (which looks in `~/Library/Application Support/Claude`) finds nothing.

**Why it happens:** `dirs.js` was designed for Linux XDG. It contains a commented-out note: "Legacy macOS path removed — ~/Library/Application Support/Claude never exists on Linux." The path aliasing in `asar_adapter.js` translates `~/Library/Application Support/Claude/LocalAgentModeSessions` → XDG, but this aliasing is designed for the asar using macOS paths while the stub uses XDG paths. On macOS native, both the asar AND the stub should use `~/Library/Application Support/Claude` — the alias becomes identity and the translation is unnecessary, but the base paths must actually be correct.

**Prevention:** `createDirs()` needs a platform branch:
- On macOS: `claudeConfigRoot = ~/Library/Application Support/Claude`
- On Linux: `claudeConfigRoot = ~/.config/Claude` (current behavior)

The cowork-specific dirs (`coworkDataRoot`, `coworkStateRoot`, etc.) can remain XDG on macOS (they are our own additions, not part of the asar's layout). Only the Claude Desktop base paths need the macOS variant.

**Detection:** Sessions are created in `~/.config/Claude/...` but the asar looks for them in `~/Library/Application Support/Claude/...`. The "Projects directory not found" error appears on every session start.

**Phase:** Phase 1 (infrastructure, `dirs.js`).

**Confidence:** HIGH — the asar_adapter.js alias source path (`~/Library/Application Support/Claude/LocalAgentModeSessions`) confirms the asar's expected path on macOS. The `dirs.js` XDG fallback behavior is directly readable.

---

### Pitfall 9: `/sessions/` Root Symlink Needs a Different Base Path on macOS

**What goes wrong:** The path translation chain (`translateVmPathStrict`) converts `/sessions/<name>/...` to `SESSIONS_BASE/<name>/...`. `SESSIONS_BASE` is `DIRS.claudeSessionsBase` which derives from `DIRS.claudeLocalAgentRoot`. On Linux this is `~/.config/Claude/local-agent-mode-sessions/sessions/`. On macOS (after fixing `dirs.js`) it will be `~/Library/Application Support/Claude/local-agent-mode-sessions/sessions/`. The root `/sessions/` symlink (created by setup) must be updated to point to the macOS path.

**Why it happens:** If `dirs.js` is fixed to return macOS paths but the `/sessions/` symlink still points to the Linux XDG path, path translation will produce paths that traverse through the wrong root. Sessions will be "created" but written to the wrong location.

**Prevention:** The root `/sessions/` symlink creation (currently in the Linux install script) must compute the target from `DIRS.claudeSessionsBase` after the platform branch is applied. If `dirs.js` is fixed first, the rest of the path chain follows automatically.

**Detection:** After fix: verify `readlink /sessions/` points to the macOS path. Sessions that appear to start but have no transcript on restart.

**Phase:** Phase 1 (infrastructure, install script).

**Confidence:** HIGH — directly follows from Pitfall 8.

---

### Pitfall 10: `readAuthTokenFromFileDescriptor` Silently Returns `null` on macOS

**What goes wrong:** `sessions_api.js:readAuthTokenFromFileDescriptor()` reads from `/proc/self/fd/<N>` — a Linux-only virtual filesystem. On macOS, `/proc/` does not exist. The function wraps the read in a try/catch and returns `null` on failure. The calling code falls through to the `_authToken` fallback, which may or may not be populated. If the sessions API is ever called on macOS and depends on the FD-based token, it will silently get no token and make unauthenticated API calls.

**Why it happens:** The `CONCERNS.md` already flags this as a known issue: "The behavior on macOS... is silent failure rather than an explicit error."

**Prevention:** The fix already identified in `CONCERNS.md` applies here: add an explicit platform check with a clear error. For the macOS port, the more important fix is ensuring the sessions API is tested on macOS with the fallback `_authToken` path (which does not use `/proc/self/fd/`). If the asar provides the token via a different mechanism on macOS, verify it reaches `_authToken` before the FD path is attempted.

**Detection:** `sessions_api.js` calls return empty or unauthorized responses. The trace log will show "token missing or empty" in `buildAuthHeaders`.

**Phase:** Phase 2 (sessions API).

**Confidence:** HIGH — the `/proc/self/fd/` dependency is directly readable in the code. macOS behavior is confirmed by the CONCERNS.md note.

---

### Pitfall 11: `asar_adapter.js` Path Alias Becomes Wrong-Way on macOS

**What goes wrong:** `DEFAULT_FILESYSTEM_PATH_ALIASES` translates `~/Library/Application Support/Claude/LocalAgentModeSessions` (macOS path) → `~/.config/Claude/local-agent-mode-sessions` (XDG path). On Linux, the asar constructs macOS-style paths which must be rewritten to XDG. On macOS native, the asar already uses `~/Library/Application Support/Claude/...` and the stub (after `dirs.js` fix) also uses that path. The alias translates the correct macOS path to an incorrect Linux path, corrupting any filesystem IPC calls that go through `wrapAliasedFileSystemHandler`.

**Why it happens:** The alias was designed for Linux-on-macOS-asar correction. On the actual macOS platform, both sides agree on the path — the alias should be identity or absent.

**Prevention:** Gate the alias application behind `REAL_PLATFORM === 'linux'`. On macOS, `DEFAULT_FILESYSTEM_PATH_ALIASES` should be an empty array (or omit the macOS→XDG translation). The developer-specific path aliases should also be removed per CONCERNS.md.

**Detection:** Filesystem IPC calls in Cowork (file open, file read) fail with ENOENT pointing to non-existent XDG paths. The trace log shows `[Cowork] Rewrote stale FileSystem path:` on macOS (it should never fire on macOS).

**Phase:** Phase 1 (infrastructure).

**Confidence:** HIGH — follows directly from the alias direction in `asar_adapter.js` lines 16–21.

---

## Minor Pitfalls

---

### Pitfall 12: `safeStorage` Keychain Name Mismatch After Stub Modification

**What goes wrong:** Claude Desktop uses `safeStorage` to encrypt the OAuth token, storing it in macOS Keychain under "Claude Safe Storage". If the app name or bundle identifier changes (e.g., because the modified/re-signed app has a different identifier from the ad-hoc signature), `safeStorage.decryptString()` will throw or return garbage — the Keychain entry it looks for will have the wrong service name. This manifests as a macOS Keychain password prompt for "Chromium Safe Storage" or a `safeStorage` decrypt failure.

**Prevention:** When ad-hoc re-signing the modified bundle, preserve the original bundle identifier: `codesign --force --deep --sign - --preserve-metadata=identifier /path/to/Claude.app`. Verify the app name remains "Claude" after signing. This is usually automatic with `codesign -` but worth confirming.

**Detection:** A Keychain password dialog appears on first launch, or the asar logs `safeStorage decrypt failed`. The `CLAUDE_CODE_OAUTH_TOKEN` is missing from spawn env vars in the trace log.

**Phase:** Phase 1 (launch infrastructure).

**Confidence:** MEDIUM — confirmed via [Electron safeStorage bug report](https://github.com/electron/electron/issues/43233) and [safeStorage API docs](https://www.electronjs.org/docs/latest/api/safe-storage).

---

### Pitfall 13: Graceful Shutdown Logic Fights macOS Dock Convention

**What goes wrong:** `frame-fix-wrapper.js` registers a `window-all-closed` handler that calls `app.exit(0)`. On Linux this is needed because the asar's handler skips quit on `darwin` (spoofed). On macOS native, the asar's handler correctly follows macOS dock convention: closing the last window does NOT quit the app; it stays in the dock. The wrapper's `window-all-closed` handler fires BEFORE the asar's, calling `app.exit(0)` unconditionally — the app quits when the window is closed, violating macOS UX convention.

**Prevention:** Gate the `window-all-closed` handler behind `REAL_PLATFORM === 'linux'`. On macOS, the asar's native behavior is correct and should not be overridden.

**Detection:** On macOS, closing the Claude window fully quits the app instead of keeping it in the dock. Users cannot reopen from the dock icon.

**Phase:** Phase 1 (launch infrastructure).

**Confidence:** HIGH — the comment at line 780 of `frame-fix-wrapper.js` explicitly documents this: "The asar's handler checks `process.platform === "darwin"` and skips quit on macOS."

---

### Pitfall 14: Wayland/X11 Launch Flags Must Be Absent on macOS

**What goes wrong:** `launch.sh` passes `--wayland-text-input-version=3`, `--ozone-platform-hint=auto`, `--enable-features=GlobalShortcutsPortal`, and `--password-store=gnome-libsecret` (or `kwallet`) to Electron. These flags are Linux/Wayland-specific. On macOS they are either silently ignored (harmless) or cause Electron to log warnings. The `--password-store` flag in particular has no macOS equivalent — on macOS the password store is always Keychain. Passing an invalid `--password-store` value may cause `safeStorage` to initialize incorrectly.

**Prevention:** The macOS launch entry point (whether a new shell script, `.app` wrapper, or modified `launch.sh`) must be written platform-conditionally, omitting all Wayland/DBus/XDG-portal flags. The macOS invocation is simpler: `open -a Claude` or direct Electron invocation without Linux flags.

**Detection:** Electron startup logs show "Unrecognized switch" warnings for the passed flags. `safeStorage.isEncryptionAvailable()` returns false.

**Phase:** Phase 1 (launch infrastructure).

**Confidence:** HIGH — macOS uses Keychain natively; `--password-store` is a Linux-only Electron flag.

---

### Pitfall 15: `enable-cowork.py` Regex May Not Find the Gate Function in the macOS Build

**What goes wrong:** `enable-cowork.py` searches the minified `index.js` for a function that matches `PLATFORM_GATE_RE` — a function that takes no arguments, checks `process.platform`, and returns `{status:"unsupported"}`. The minification patterns in the macOS build may differ from the Linux build because Claude Desktop ships different Electron versions or builds on different toolchains for macOS vs Linux. The existing `KNOWN_PATTERNS` (`xPt`, `wj`) were reverse-engineered from specific Linux builds.

**Prevention:** After extracting the macOS `app.asar`, run `enable-cowork.py` against the macOS `index.js` in dry-run mode and verify it finds and replaces the correct function. If the regex fails, inspect the minified code manually for the platform gate and update the patterns. Add the new pattern to `KNOWN_PATTERNS` with a date stamp.

**Detection:** `enable-cowork.py` exits with "No platform gate function found" or the Cowork feature is absent from the UI after patching.

**Phase:** Phase 1 (patching).

**Confidence:** MEDIUM — the regex fragility is documented in CONCERNS.md. Whether the macOS build has different minification is LOW confidence without a live macOS binary.

---

## Phase-Specific Warnings

| Phase Topic | Likely Pitfall | Mitigation |
|-------------|---------------|------------|
| Phase 0 / Architecture validation | ASAR integrity fuse enabled (Pitfall 3) | Check fuses before writing install code |
| Phase 1 / Install workflow | App Management TCC blocks asar writes (Pitfall 1) | Work from `~/Applications/` copy, not `/Applications/` |
| Phase 1 / Launch script | Broken code signature after asar repack (Pitfall 2) | Ad-hoc re-sign + quarantine removal in launch script |
| Phase 1 / Launch script | Disclaimer binary writes into live app bundle (Pitfall 5) | Gate disclaimer creation behind `REAL_PLATFORM === 'linux'` |
| Phase 1 / `dirs.js` | XDG paths used where macOS paths expected (Pitfall 8) | Platform branch in `createDirs()` |
| Phase 1 / `dirs.js` | `/sessions/` symlink points to wrong base path (Pitfall 9) | Recompute after `dirs.js` fix |
| Phase 1 / `asar_adapter.js` | Path alias inverts correct macOS paths (Pitfall 11) | Gate alias behind `REAL_PLATFORM === 'linux'` |
| Phase 1 / Launch flags | Wayland/DBus flags break macOS Electron startup (Pitfall 14) | Platform-conditional launch entry point |
| Phase 1 / enable-cowork.py | Regex misses gate function in macOS build (Pitfall 15) | Dry-run verify before shipping |
| Phase 2 / Session communication | Bridge patch skipped on macOS native (Pitfall 4) | Replace platform check with `NO_MITM_PROXY` semantic flag |
| Phase 2 / Auth | `CLAUDE_CODE_OAUTH_TOKEN` absent in macOS spawn env (Pitfall 6) | Verify asar spawn env vars empirically on first macOS test run |
| Phase 2 / Binary discovery | Claude CLI not found via `/opt/homebrew/bin/` (Pitfall 7) | Add Homebrew Apple Silicon path to `resolveClaudeBinaryPath()` |
| Phase 2 / Sessions API | FD-based token read returns null silently (Pitfall 10) | Verify `_authToken` fallback works; add explicit platform error |
| Phase 3 / Shutdown | `window-all-closed` fights macOS dock convention (Pitfall 13) | Gate handler behind `REAL_PLATFORM === 'linux'` |
| Any phase / Keychain | safeStorage name mismatch after re-sign (Pitfall 12) | Preserve bundle identifier in ad-hoc codesign |

---

## Sources

- macOS App Management / TCC: [lapcatsoftware.com App Management article](https://lapcatsoftware.com/articles/AppManagement.html), [Red Canary: Mac application bundles](https://redcanary.com/blog/mac-application-bundles), [L3Harris: Evolution of TCC on Ventura](https://www.l3harris.com/newsroom/editorial/2025/01/evolution-tcc-ventura)
- Gatekeeper / code signing: [rsms macOS distribution gist](https://gist.github.com/rsms/929c9c2fec231f0cf843a1a746a416f5), [HackTricks: macOS Electron injection](https://hacktricks.wiki/en/macos-hardening/macos-security-and-privilege-escalation/macos-proces-abuse/macos-electron-applications-injection.html)
- ASAR Integrity Fuse: [Electron ASAR Integrity docs](https://www.electronjs.org/docs/latest/tutorial/asar-integrity), [Electron Fuses docs](https://www.electronjs.org/docs/latest/tutorial/fuses)
- safeStorage / Keychain: [Electron safeStorage API](https://www.electronjs.org/docs/latest/api/safe-storage), [Electron issue #43233 (Keychain name mismatch)](https://github.com/electron/electron/issues/43233)
- macOS GUI app PATH: [Electron issue #5626 (PATH lost in production)](https://github.com/electron/electron/issues/5626), [Homebrew Apple Silicon PATH discussion](https://github.com/orgs/Homebrew/discussions/938)
- SIP and DYLD stripping: [Hynek: Surprising Consequences of macOS Environment Variable Sanitization](https://hynek.me/articles/macos-dyld-env/), [Apple Developer: Hardened Runtime](https://developer.apple.com/documentation/security/hardened-runtime)
- Claude Desktop asar location: community-confirmed `/Applications/Claude.app/Contents/Resources/app.asar`
- Internal codebase: `stubs/frame-fix/frame-fix-wrapper.js`, `stubs/cowork/dirs.js`, `stubs/cowork/asar_adapter.js`, `stubs/@ant/claude-swift/js/index.js`, `stubs/cowork/sessions_api.js`, `stubs/cowork/session_orchestrator.js`, `.planning/codebase/CONCERNS.md`, `CLAUDE.md`
