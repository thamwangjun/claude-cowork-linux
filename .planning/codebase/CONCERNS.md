# Codebase Concerns

**Analysis Date:** 2026-04-15

## Tech Debt

**`ipc-handler-setup.js` is an untracked build artifact:**
- Issue: The primary IPC handler lives in `linux-app-extracted/` (inside the extracted app tree), which is a build artifact not committed to git. Changes must be made directly to `linux-app-extracted/ipc-handler-setup.js`, then the `.asar` is repacked. No source-of-truth copy exists in `stubs/`.
- Files: `linux-app-extracted/` (untracked directory)
- Impact: The file is invisible to git diff, cannot be reviewed in PRs, and is wiped on re-extraction (e.g., when updating Claude Desktop). Any work done in the file must be manually re-applied after updates.
- Fix approach: Extract `ipc-handler-setup.js` logic into files under `stubs/cowork/` that get synced by `launch.sh` (as is done for all other cowork modules). The `launch.sh` sync loop already copies `stubs/cowork/*.js` into `linux-app-extracted/cowork/`.

**Hardcoded developer-specific path aliases in `asar_adapter.js`:**
- Issue: `DEFAULT_FILESYSTEM_PATH_ALIASES` in `stubs/cowork/asar_adapter.js` contains two project-specific path mappings (`~/dev/claude-cowork-linux/backend` → `~/dev/claude-linux/backend` and `~/dev/claude-cowork-linux/cowork-ui`) that are specific to the original developer's machine and serve no purpose for any other user.
- Files: `stubs/cowork/asar_adapter.js` lines 24–30
- Impact: Dead code that adds confusion. The condition is harmless (aliases only activate if the source path exists) but degrades maintainability.
- Fix approach: Remove the two developer-specific entries; keep only the macOS `Library/Application Support` → XDG translation.

**Hardcoded Claude Code version stub in `linux_ipc_stubs.js`:**
- Issue: `STUB_CLAUDE_CODE_VERSION = '2.1.72'` is a static string returned to the webapp as the installed Claude Code version. As the actual CLI version drifts ahead of this stub value, version checks in the webapp may fail or show stale UI.
- Files: `stubs/cowork/linux_ipc_stubs.js` line 13
- Impact: Version-gated features in newer CLI builds may be locked out. UI may show incorrect version information.
- Fix approach: At startup, resolve the actual `claude --version` output and populate the stub value dynamically. Fall back to a recent known-good version if resolution fails.

**Hardcoded Anthropic API beta header in `sessions_api.js`:**
- Issue: `ANTHROPIC_BETA = 'oauth-2025-04-20,ccr-byoc-2025-07-29'` is a fixed string. Beta flags are time-limited and the `ccr-byoc-2025-07-29` flag will expire after July 2025.
- Files: `stubs/cowork/sessions_api.js` lines 10–11
- Impact: After beta expiry, session API calls using this header may receive 400 or degraded responses from the Anthropic API.
- Fix approach: Pull beta header values from environment or from the asar's own network requests (which include up-to-date headers). Add a comment with an expected expiry date.

**`enable-cowork.py` contains known minified function names that go stale:**
- Issue: `KNOWN_PATTERNS` in `enable-cowork.py` contains exact string patterns for specific Claude Desktop builds (`xPt`, `wj`). Each update to Claude Desktop changes minified names. The regex fallback exists but is tried after exact patterns; if exact patterns grow stale, they are useless noise.
- Files: `enable-cowork.py` lines 21–28
- Impact: Low — the regex fallback catches most cases. But stale `KNOWN_PATTERNS` entries can trigger false matches if minified code coincidentally contains those substrings.
- Fix approach: Remove or date-stamp stale known patterns after each Claude Desktop update cycle.

**`setTimeout(100)` race condition for startup events in swift stub:**
- Issue: `stubs/@ant/claude-swift/js/index.js` emits `guestConnectionChanged` and `guestReady` via `setTimeout(() => {...}, 100)`. The 100ms delay is arbitrary and designed to simulate macOS VM startup latency; it races with Electron's app-ready event.
- Files: `stubs/@ant/claude-swift/js/index.js` lines 1875–1880
- Impact: On slow machines or under load, the 100ms window may not be long enough for all listeners to register before events fire. Events dropped silently.
- Fix approach: Replace the fixed timeout with event-driven startup — emit `guestReady` in response to the `app-ready` or first `webContents` creation event via the Electron `app` module.

**`on()` and `emit()` are monkey-patched for debug logging on the exported instance:**
- Issue: At module load time, `stubs/@ant/claude-swift/js/index.js` wraps `instance.on` and `instance.emit` with versions that always call `console.log(...)`. This adds a `console.log` to every single EventEmitter subscription and emission on the singleton, including high-frequency events like `stdout` data.
- Files: `stubs/@ant/claude-swift/js/index.js` lines 1900–1909
- Impact: Performance degradation during active sessions (every stdout line from the CLI triggers `console.log`). Also pollutes logs with event names for every subscribed event.
- Fix approach: Gate the wrapper behind `CLAUDE_COWORK_VERBOSE` or remove it entirely — the events are already traced via `trace()` at the call sites.

---

## Known Bugs

**Computer use TCC stubs conflict (granted vs. denied):**
- Symptoms: `COMPUTER_USE_TCC_DENIED` is returned by the early `getSyntheticIPCResponse` path, while `COMPUTER_USE_TCC_GRANTED` is returned by the per-window `getLinuxIpcOverrides` path. Depending on which handler fires first, the UI may show "permission denied" then flip to "granted" (or vice versa), producing confusing UX.
- Files: `stubs/cowork/linux_ipc_stubs.js` lines 31–46, `stubs/cowork/ipc_overrides.js`
- Trigger: Reproducible whenever the app queries `ComputerUse_$_getTCCStatus` near initialization.
- Workaround: Computer use is not a supported feature on Linux; both stubs effectively disable it. The flip is cosmetic in practice.

**`captureScreenshot` and `captureWindowScreenshot` return `null` silently:**
- Symptoms: Any part of the UI that invokes screenshot capture gets `null` with no error. The failure is swallowed.
- Files: `stubs/@ant/claude-swift/js/index.js` lines 776–783
- Trigger: Any UI action that requests a screenshot (e.g., computer use features).
- Workaround: None. Computer use requiring screenshots is not functional on Linux.

**`getOpenDocuments` always returns an empty array:**
- Symptoms: The "open documents" feature of the quick-access overlay has no data. Any UI relying on recently opened file context gets empty results.
- Files: `stubs/@ant/claude-swift/js/index.js` lines 788–793
- Trigger: Any invocation of `desktop.getOpenDocuments()`.
- Workaround: None currently. GTK recent files integration would require `libgtk` bindings.

**`getOpenWindows` calls `wmctrl` which may not be installed:**
- Symptoms: On systems without `wmctrl` (most Wayland-only setups), `getOpenWindows` silently returns `[]`. On X11/XWayland systems with `wmctrl`, the output parses incorrectly for windows with multi-space titles.
- Files: `stubs/@ant/claude-swift/js/index.js` lines 795–813
- Trigger: Any invocation of `desktop.getOpenWindows()`.
- Workaround: Silent fallback to empty array means the feature degrades gracefully.

---

## Security Considerations

**`execFileSync('notify-send', ...)` on main process blocks Electron event loop:**
- Risk: Notification delivery via `execFileSync` in `stubs/@ant/claude-swift/js/index.js` is synchronous and runs on the Electron main process. If `notify-send` hangs (e.g., D-Bus unavailable), the entire app freezes until the 5000ms timeout expires.
- Files: `stubs/@ant/claude-swift/js/index.js` lines 759–764
- Current mitigation: 5-second timeout on `execFileSync`. Command injection is prevented (argument array used).
- Recommendations: Convert to `execFile` (async) with a short timeout. Silence errors completely — notifications are non-critical.

**`sessions_api.js` uses `execFileSync('curl', ...)` on the main process synchronously:**
- Risk: HTTP requests made through the sessions API use `execFileSync('curl', ...)`, which blocks the Electron main process for the duration of the request. With `CURL_MAX_TIME_SECONDS = 5`, a network timeout will freeze the UI for 5 seconds.
- Files: `stubs/cowork/sessions_api.js` lines 117–141
- Current mitigation: Short timeouts configured. `curl` must be installed separately (not guaranteed on all Linux distros).
- Recommendations: Replace with `node-fetch` or native `http` module. `curl` is not guaranteed to be present. The blocking call is particularly problematic since it runs in the Electron main process context.

**`readAuthTokenFromFileDescriptor` reads from `/proc/self/fd/N` (Linux-specific):**
- Risk: `/proc/self/fd/` is Linux-specific. The code compiles and runs but silently returns `null` on any non-Linux platform. Since this project explicitly targets Linux, this is acceptable, but the behavior on macOS (e.g., during development) is silent failure rather than an explicit error.
- Files: `stubs/cowork/sessions_api.js` lines 151–169
- Current mitigation: Graceful fallback to `null` with trace logging.
- Recommendations: Add an explicit platform check with a clear error message for non-Linux contexts.

**Log rotation not implemented for trace files:**
- Risk: `~/.local/state/claude-cowork/logs/claude-swift-trace.log` grows unboundedly. Every session, every stdin/stdout byte (when `TRACE_IO=1`), and every IPC call appends to the same file.
- Files: `stubs/@ant/claude-swift/js/index.js` lines 76–85
- Current mitigation: Log files use restrictive permissions (`0o600`). No rotation.
- Recommendations: Implement log rotation (size-based or daily) using `logrotate` integration or an in-process rolling file strategy.

---

## Performance Bottlenecks

**Synchronous `curl` HTTP requests block the Electron main process:**
- Problem: All sessions API calls (`createSession`, `listSessions`, `postEvent`) use `execFileSync('curl', ...)`, which blocks the Node.js event loop.
- Files: `stubs/cowork/sessions_api.js` lines 117–141
- Cause: The sessions API was designed to be called synchronously from spawn-path code that runs in a single-threaded context. Converting to async would require threading spawn preparation through Promise chains.
- Improvement path: Move sessions API calls to a worker thread or async context using `child_process.execFile` with callbacks.

**`createMountSymlinks` is called on every spawn, including resume spawns:**
- Problem: `stubs/@ant/claude-swift/js/index.js`'s `createMountSymlinks()` performs filesystem stat, mkdir, and symlink operations on every `vm.spawn()` call, even when mounts are unchanged between resume spawns.
- Files: `stubs/@ant/claude-swift/js/index.js` lines 267–385
- Cause: No caching of mount state between spawns.
- Improvement path: Cache mount state per session name and skip re-creation if symlinks are already correct.

**211 `trace()`/`console.log()` calls in `stubs/@ant/claude-swift/js/index.js`:**
- Problem: The swift stub emits over 200 log lines on every spawn, including per-byte IO traces when `TRACE_IO=1`. In production use, even without `TRACE_IO`, every spawn path generates extensive trace output.
- Files: `stubs/@ant/claude-swift/js/index.js` (211 logging calls)
- Cause: Comprehensive debug logging left at production verbosity.
- Improvement path: Gate verbose trace calls behind `CLAUDE_COWORK_VERBOSE` environment variable. Already partially done for some paths.

---

## Fragile Areas

**`ipc-handler-setup.js` — primary IPC handler not in source control:**
- Files: `linux-app-extracted/ipc-handler-setup.js` (untracked)
- Why fragile: This file contains all `LocalAgentModeSessions_$_*` handler implementations (start, stop, sendMessage, getTranscript, etc.). It is extracted from the `app.asar` and lives outside git. If the extracted tree is removed or recreated, all changes are lost.
- Safe modification: Edit directly in `linux-app-extracted/`, then repack via `launch.sh`. Re-apply changes after every Claude Desktop update.
- Test coverage: No automated tests cover `ipc-handler-setup.js` functions. The `session_orchestrator.test.cjs` tests the orchestrator but not the IPC handler layer.

**`patchBridgeForwardEvent` detects the bridge class heuristically:**
- Files: `stubs/frame-fix/frame-fix-wrapper.js` lines 78–146
- Why fragile: The patch detects the bridge `EventEmitter` instance by intercepting the first `on('remote_session_start', ...)` subscription. This heuristic depends on the minified class maintaining the same event name and subscription order. Any refactor by Anthropic that changes the event name or subscription sequence will silently skip the patch.
- Safe modification: After every Claude Desktop update, verify `[bridge-patch] forwardEvent patched` appears in logs.
- Test coverage: `frame_fix_wrapper.test.cjs` exists but cannot easily simulate the bridge class internals.

**`enable-cowork.py` regex fragility:**
- Files: `enable-cowork.py` lines 32–38
- Why fragile: The `PLATFORM_GATE_RE` regex assumes the platform-gate function always (1) has no arguments, (2) uses the exact pattern `process.platform`, and (3) immediately returns `{status:"unsupported"}`. Any restructuring of the function body (e.g., adding try/catch, assignment to local variable, or inlining) will cause the regex to miss the function and block the install.
- Safe modification: Test `enable-cowork.py` against a freshly extracted `index.js` on each Claude Desktop update before releasing.
- Test coverage: No automated tests for `enable-cowork.py`.

**`BLOCKED_ENV_KEY_PATTERN` is deliberately narrow and may miss new credential keys:**
- Files: `stubs/@ant/claude-swift/js/index.js` lines 107–113
- Why fragile: The pattern blocks `oauth_token`, `bearer_token`, `session_cookie`, and `ANTHROPIC_AUTH_TOKEN`. New Claude Desktop features may introduce new credential-carrying env var keys (e.g., `CLAUDE_SESSION_KEY`, `CLAUDE_REFRESH_TOKEN`) that bypass the allowlist.
- Safe modification: Review `filterEnv()` behavior after every Claude Desktop update by checking `[TRACE] spawn envVars auth keys from asar` in the trace log.
- Test coverage: `credential_classifier.test.cjs` covers classification; `bridge_credentials.test.cjs` covers specific token patterns.

**Path translation chain has multiple failure modes that silently degrade:**
- Files: `stubs/cowork/session_orchestrator.js` `translateHostConfigDir()`, `stubs/@ant/claude-swift/js/index.js` spawn path (lines ~1466–1530)
- Why fragile: If `CLAUDE_CONFIG_DIR` fails to translate (e.g., path doesn't start with `/sessions/`), the code falls through to use the untranslated path. The CLI then writes transcripts to the wrong tree, producing empty transcripts on restart with no error message.
- Safe modification: After any change to path translation logic, verify with `grep "Translated envVar CLAUDE_CONFIG_DIR" ~/.local/state/claude-cowork/logs/claude-swift-trace.log` per the debugging guide.
- Test coverage: `dirs.test.cjs` covers path translation functions; end-to-end transcript path chain is not automatically tested.

---

## Scaling Limits

**In-memory `_processes` Map in `SwiftAddonStub` has no upper bound:**
- Current capacity: Unlimited process handles in `this._processes` and `this._processStates` maps.
- Limit: Process handles are cleaned up on exit (`_processes.delete`). However, `processState` objects accumulate `stdinHistory` (all stdin chunks for replay on retry), which grows with conversation length. Long sessions will accumulate large buffers.
- Scaling path: Implement a max buffer size for `stdinHistory` per process, truncating oldest entries.

**`files.jsonl` registry grows unboundedly per session:**
- Current capacity: Per-session file registry at `~/.local/share/claude-cowork/sessions/<id>/files.jsonl` appends every file access indefinitely.
- Limit: No compaction or size limit.
- Scaling path: Implement periodic compaction (deduplicate entries by path, keep most recent access per file).

---

## Dependencies at Risk

**`curl` required as an external runtime dependency for sessions API:**
- Risk: `stubs/cowork/sessions_api.js` shells out to `curl` for all HTTP requests. `curl` is not guaranteed on all Linux distributions (e.g., minimal Alpine/Arch installs).
- Impact: Sessions API calls fail silently with an `ENOENT` spawn error. Session creation and event posting stop working.
- Migration plan: Replace `execFileSync('curl', ...)` with Node's built-in `https` module or the already-available `node-fetch` (Electron bundles a `fetch` global since Electron 21).

**`notify-send` required for notifications:**
- Risk: `stubs/@ant/claude-swift/js/index.js` calls `execFileSync('notify-send', ...)`. Not present on KDE Plasma (uses `kdialog`) or systems without `libnotify`.
- Impact: Notifications silently fail. Non-critical.
- Migration plan: Use Electron's `Notification` API directly instead of shelling out.

**`wmctrl` required for window listing:**
- Risk: `stubs/@ant/claude-swift/js/index.js` calls `execFileSync('wmctrl', ...)`. Not available on Wayland-native sessions (no XWayland).
- Impact: `getOpenWindows()` silently returns `[]`. Feature is non-critical.
- Migration plan: Use `wnck` bindings or a Wayland-native approach (e.g., `wlr-foreign-toplevel-management` protocol).

**`asar` CLI tool required by `launch.sh`:**
- Risk: `launch.sh` calls `asar pack` to repack the application. If `asar` is not in `PATH`, launch fails with a cryptic error.
- Impact: App cannot launch at all.
- Migration plan: Check for `asar` at the top of `launch.sh` and emit a clear error with install instructions (`npm install -g @electron/asar`).

---

## Missing Critical Features

**No automated test for the full spawn → transcript chain:**
- Problem: The most critical path (spawn → CLI runs → transcript written → transcript read on restart) has no end-to-end automated test. Each link is unit-tested individually, but the chain is only verified manually.
- Blocks: Regressions in path translation, symlink creation, or CLI argument handling can ship undetected.

**No version compatibility matrix or update procedure for Claude Desktop upgrades:**
- Problem: When Anthropic releases a new Claude Desktop version, there is no checklist or automated test to verify which patches still apply. The minified function names change, new IPC channels appear, and env var sets evolve.
- Blocks: Each update requires manual reverse-engineering, recreating the work done during initial porting.

**Computer use features are completely absent on Linux:**
- Problem: `captureScreenshot`, `captureWindowScreenshot`, and TCC permission checks are all stubs. The computer use UI appears (due to `COMPUTER_USE_TCC_GRANTED` stub), but any screenshot-dependent operation fails silently.
- Blocks: Claude's computer use capabilities cannot work on Linux through this layer.

---

## Test Coverage Gaps

**`ipc-handler-setup.js` (primary IPC handler) — zero test coverage:**
- What's not tested: All `LocalAgentModeSessions_$_*` IPC handlers (`start`, `stop`, `sendMessage`, `getTranscript`, `getAll`, `getSession`), session state hydration on startup, `ensureAsarClaudeConfigDir()`, `migrateTranscriptsForExistingSessions()`.
- Files: `linux-app-extracted/ipc-handler-setup.js`
- Risk: Any regression in IPC handler logic ships silently. This file is the most-edited file in the project.
- Priority: High

**`frame-fix-wrapper.js` patch for `patchBridgeForwardEvent` — untestable in unit tests:**
- What's not tested: The bridge patching logic requires a real Electron `EventEmitter` instance with `forwardEvent` and `activeSessions` properties. Unit tests in `frame_fix_wrapper.test.cjs` cannot simulate this.
- Files: `stubs/frame-fix/frame-fix-wrapper.js` lines 78–146
- Risk: A Claude Desktop update that changes the bridge event name or class shape will silently break dispatch mode.
- Priority: High

**`enable-cowork.py` patch script — no tests:**
- What's not tested: Pattern matching against real minified `index.js` content, brace-counting parser, known pattern list validity.
- Files: `enable-cowork.py`
- Risk: A failed patch produces a broken install with a confusing error. The regex fallback may silently match the wrong function.
- Priority: Medium

**`sessions_api.js` remote session creation flow — tested only with mocks:**
- What's not tested: Real `curl` invocation path, CRLF injection rejection with actual control characters, FD-based token reading on actual file descriptors (tests mock `readFileSync`).
- Files: `stubs/cowork/sessions_api.js`
- Risk: A regression in the curl argument construction or response parsing would only surface at runtime.
- Priority: Medium

---

*Concerns audit: 2026-04-15*
