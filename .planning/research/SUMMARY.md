# Project Research Summary

**Project:** Claude Cowork — Native macOS Port
**Domain:** Electron stub-injection, cross-platform Cowork layer
**Researched:** 2026-04-15
**Confidence:** HIGH (stack and architecture verified against live macOS installation; two behavioral unknowns rated MEDIUM/LOW)

---

## Executive Summary

This project ports the existing Linux Cowork layer to macOS native by adapting the same JS-stub-replaces-Swift-addon approach that already works on Linux. The codebase is already largely platform-neutral; only five files require meaningful changes. The central constraint that makes macOS harder than Linux is Electron's security fuses: `EnableEmbeddedAsarIntegrityValidation` and `OnlyLoadAppFromAsar` are both active in Claude Desktop's macOS build (empirically verified). This means the install workflow must disable those two fuses via `@electron/fuses`, repack the asar, update the `ElectronAsarIntegrity` hash in `Info.plist`, and ad-hoc re-sign the bundle before any JS stub code ever runs.

The recommended approach is a runtime platform-branch strategy (not a fork): add `REAL_PLATFORM === 'darwin'` conditionals inside the five affected files rather than creating parallel platform files. `dirs.js` is the foundational change — every other module derives its paths from `createDirs()`, so the macOS path branch (`~/Library/Application Support/Claude`) must be implemented and validated first. Two Linux-specific behaviors must be explicitly suppressed on macOS: the `asar_adapter.js` path aliases (which translate correct macOS paths to non-existent XDG paths) and the `disclaimer` binary creation (which would overwrite the real, signed binary inside the app bundle).

The highest risk to v1 is not the code changes — those are bounded and well-understood. The risk is two behavioral unknowns that require empirical validation on the first macOS test run: (1) whether `Claude.app/Contents/MacOS/Claude` accepts a custom `.asar` argument under its hardened runtime, and (2) whether the macOS asar includes `CLAUDE_CODE_OAUTH_TOKEN` in `vm.spawn()` env vars (the original macOS design used a MITM proxy for auth, so it may not). Both must be confirmed before building session features; failing either results in either no launch or silent 401 errors.

---

## Key Findings

### Recommended Stack

The macOS port uses the same Node.js-only stub approach as Linux, with one new dependency. All critical claims were verified against a live `/Applications/Claude.app` installation (Claude Desktop v1.569.0, macOS 26.4).

The only new npm addition is `@electron/fuses` (^1.8.0) to read and flip the Electron fuse wire in the Framework binary. All other tools are already present: `@electron/asar` for extraction and repacking, `codesign` and `plutil` as macOS built-ins for re-signing and plist editing. The app uses Electron 40.8.5 on macOS (vs 40.4.1 on Linux — same major version, no compatibility issues for stub code).

**Core tools:**
- `@electron/fuses` ^1.8.0 — disable ASAR integrity and OnlyLoadAppFromAsar fuses — only new addition required
- `@electron/asar` (existing) — extract, patch, repack `app.asar`
- `codesign` (system) — ad-hoc re-sign after asar repack
- `plutil` (system) — update `ElectronAsarIntegrity` hash in `Info.plist`
- `enable-cowork.py` (existing) — platform-neutral; no changes to the script itself

**Install sequence (verified against fuse state):**
1. Flip fuses: disable `EnableEmbeddedAsarIntegrityValidation` (index 4) and `OnlyLoadAppFromAsar` (index 5)
2. Extract asar, apply entry-point patch and stub replacement (skip titlebar and resource-path patches on macOS)
3. Compute SHA256 of repacked asar, update `Info.plist`
4. `codesign --force --deep --sign - /path/to/Claude.app` (preserve bundle identifier)
5. `xattr -dr com.apple.quarantine /path/to/Claude.app`

### Expected Features

All seven table-stakes features from FEATURES.md must be delivered in Phase 1. The shared/unchanged feature set (session lifecycle, IPC intercept, stream protocol, session persistence, transcript storage, credential filtering, path traversal protection) requires zero changes — these are already platform-neutral.

**Must have (table stakes for macOS to function at all):**
- `dirs.js` macOS path branch (`~/Library/Application Support/Claude`) — without this, all session storage goes to the wrong location
- `asar_adapter.js` alias disabled on darwin — current aliases translate correct macOS paths to non-existent XDG paths
- macOS Claude Code CLI binary discovery (`/opt/homebrew/bin/claude` for Apple Silicon) — Homebrew is absent from current candidate list
- Cowork feature gate applied to macOS asar — must be patched before launch (verify: may be no-op since real platform is already darwin)
- `disclaimer` creation guarded behind `REAL_PLATFORM === 'linux'` — real binary exists in macOS app bundle; overwriting breaks code signing
- `xdg-open` → `open` substitution in `claude-native/index.js` — `xdg-open` is not available on macOS by default
- macOS launch entry point without Linux-only flags — `--password-store`, Wayland/Ozone flags, and `--no-sandbox` must be omitted

**Should have (parity with Linux behavior):**
- `revealInFinder` using `open -R` — real macOS native behavior rather than the xdg-open fallback
- `getSystemTheme` returning real macOS theme via `nativeTheme.shouldUseDarkColors` — cosmetic correctness
- Login items (`getLoginItemSettings` / `setLoginItemSettings`) passing through to Electron's native API — current stub just disables the feature

**Defer:**
- `--no-sandbox` removal on macOS — needs empirical validation that macOS sandbox works without it; keeping it as safety net is acceptable for v1
- Dock icon badge via `app.dock.setBadge()` — cosmetic; not needed for Cowork function

### Architecture Approach

The platform-variable boundary runs through exactly two structural seams: `dirs.js` (path roots) and `frame-fix-wrapper.js` (five runtime behavior guards). Everything above those files (session orchestration, persistence, IPC intercept, security, stream protocol) is already path-abstracted and platform-neutral. The recommended pattern is runtime `REAL_PLATFORM` branching within each affected file, mirroring the pattern already established in `frame-fix-wrapper.js`.

**Files requiring changes (5 total):**
1. `stubs/cowork/dirs.js` — add `darwin` branch for `~/Library/Application Support/Claude` paths; all other modules derive from this
2. `stubs/@ant/claude-swift/js/index.js` — add `darwinCandidates` array for Homebrew binary paths alongside existing `linuxCandidates`
3. `stubs/frame-fix/frame-fix-wrapper.js` — add `REAL_PLATFORM === 'linux'` guards to TMPDIR fix, disclaimer binary creation, global shortcut default, and graceful quit on window close; replace the bridge forward-event platform check with semantic `NO_MITM_PROXY = true` flag
4. `stubs/@ant/claude-native/index.js` — branch `xdg-open` vs `open` on `REAL_PLATFORM`
5. `launch-macos.sh` (new file) — macOS-specific launch script without Linux flags; do not modify `launch.sh`

**Files requiring verification (2 total):**
- `stubs/cowork/asar_adapter.js` — gate `DEFAULT_FILESYSTEM_PATH_ALIASES` behind `REAL_PLATFORM === 'linux'`; do not rely on `pathExists` guard alone
- `stubs/cowork/ipc_overrides.js` — functions named `getLinuxIpcOverrides` are actually cross-platform; rename-only, no behavioral change

**asar extraction source difference:**
- Linux: `linux-app-extracted/` (from fetched DMG)
- macOS: `macos-app-extracted/` (from `/Applications/Claude.app/Contents/Resources/app.asar`) — keep as separate directories

### Critical Pitfalls

1. **App Management TCC blocks in-place asar modification** — Do not run the install script against `/Applications/Claude.app` directly. Work from a copy in `~/Applications/` or `~/Library/Application Support/claude-cowork/app/`. Detection: writes silently fail (EPERM), patched files show unchanged content after the script runs.

2. **Gatekeeper blocks modified app bundle** — After every asar repack, ad-hoc re-sign (`codesign --force --deep --sign -`) and remove quarantine attribute (`xattr -dr com.apple.quarantine`). Must be in the launch/install script, not a one-time manual step. Preserve bundle identifier to avoid Keychain service name mismatch.

3. **Bridge forward-event patch skipped on macOS — silent message drop** — The bridge patch that routes CLI stdout to the UI is currently gated behind `REAL_PLATFORM === 'linux'`. On macOS native (no MITM proxy), this must also apply. Without it, messages are "sent" and the CLI runs, but no response ever appears in the UI. Fix: replace the platform check with `const NO_MITM_PROXY = true`. Highest-consequence code mistake and easiest to miss.

4. **`CLAUDE_CODE_OAUTH_TOKEN` may be absent in macOS `vm.spawn()` env vars** — The original macOS design routes auth through a MITM proxy in the VM; the asar may not pass `CLAUDE_CODE_OAUTH_TOKEN` in spawn env vars on macOS. Must be verified empirically on the first macOS test run. Log spawn env vars (redacted) and compare to Linux baseline.

5. **`disclaimer` binary overwrites the live signed app bundle** — The disclaimer creation block in `frame-fix-wrapper.js` resolves its target path relative to `process.resourcesPath`, which on macOS points inside `Claude.app/Contents/`. On macOS, the real disclaimer binary already exists there; creating a shim overwrites it and invalidates the code signature. Fix: gate behind `REAL_PLATFORM === 'linux'`.

---

## Implications for Roadmap

### Phase 0: Architecture Validation (Pre-Code)

**Rationale:** Two unknowns can invalidate the entire approach before any code is written. Both must be confirmed by direct inspection or a minimal test, not assumed.

**Delivers:** Go/no-go decision on the patching strategy; confirmed auth mechanism for macOS.

**Must answer:**
1. Does `Claude.app/Contents/MacOS/Claude` accept a custom `.asar` as its first argument under the hardened runtime? If not, fallback is a separately-installed `electron` binary.
2. Does the macOS asar include `CLAUDE_CODE_OAUTH_TOKEN` in `vm.spawn()` env vars? Read `LocalAgentModeSessionManager` in the extracted macOS asar.

**Avoids:** Pitfall 3 (ASAR integrity fuse — already confirmed enabled), Pitfall 6 (auth token assumption).

**Research flag:** Standard patterns apply for fuse-flipping and ad-hoc re-signing. The Electron binary invocation question needs a 30-minute empirical test, not a research phase.

---

### Phase 1: Foundation Infrastructure

**Rationale:** `dirs.js` is the single dependency for all other modules. Nothing else can be tested correctly until the macOS path root is right. The rest of Phase 1 eliminates all macOS-specific crashes and install blockers so that a single clean launch is achievable.

**Delivers:** The app launches on macOS without crashing, the CLI binary is found, sessions storage goes to the correct location, and the code signature remains valid after patching.

**Addresses:** macOS config path, asar_adapter alias disable, disclaimer guard, launch entry point without Linux flags, install workflow.

**Implements:** `dirs.js` macOS branch, `asar_adapter.js` alias gating, `frame-fix-wrapper.js` disclaimer and window-close guards, `launch-macos.sh`, fuse-flipping and re-signing in install script.

**Avoids:** Pitfalls 1 (TCC App Management), 2 (Gatekeeper), 5 (disclaimer overwrite), 8 (XDG paths), 9 (/sessions symlink wrong base), 11 (alias inversion), 13 (window-close convention), 14 (Wayland flags).

**Dependency note:** `dirs.js` change must be validated before any other Phase 1 items are tested. All other Phase 1 items can be parallelized.

**Pre-implementation check:** Inspect macOS asar's session manager to confirm directory name (`local-agent-mode-sessions` vs `claude-code-sessions`) before implementing `dirs.js`. MEDIUM confidence that v1.1.4498+ uses `claude-code-sessions`.

**Research flag:** Standard patterns apply — all required changes are fully specified in ARCHITECTURE.md with file paths and line references.

---

### Phase 2: Session Communication

**Rationale:** Once the app launches cleanly, the next dependency is a successful message round-trip. This phase adds macOS CLI binary candidates, fixes the bridge patch (most dangerous omission), and validates auth end-to-end.

**Delivers:** A Cowork session that sends a message and receives a response on macOS. This is the functional parity milestone.

**Addresses:** macOS CLI binary discovery, Cowork feature gate verification, first message round-trip.

**Implements:** `claude-swift/index.js` darwin binary candidates, `frame-fix-wrapper.js` bridge patch `NO_MITM_PROXY` flag, `claude-native/index.js` `open` substitution.

**Avoids:** Pitfall 4 (bridge forward-event — silent message drop), Pitfall 6 (CLAUDE_CODE_OAUTH_TOKEN absent), Pitfall 7 (Homebrew PATH not in GUI app), Pitfall 10 (sessions_api /proc/self/fd).

**Critical gate:** Before writing any session feature code, confirm the auth token is present in spawn env vars (from Phase 0 finding). If absent, resolve auth before continuing.

**Research flag:** The bridge patch fix is straightforward once identified. Binary discovery paths are HIGH confidence. Auth token question should be answered in Phase 0.

---

### Phase 3: Parity and Polish

**Rationale:** After functional Cowork on macOS, bring macOS-specific behaviors to parity rather than leaving Linux-compensating stubs in place.

**Delivers:** Full macOS behavioral parity — native file reveal, real system theme, login items, correct shutdown convention.

**Addresses:** `revealInFinder` with `open -R`, `getSystemTheme` real value, login items native pass-through.

**Implements:** `ipc_overrides.js` rename for clarity, login items override removal on darwin, `sessions_api.js` explicit platform error for `/proc/self/fd/`.

**Avoids:** Pitfall 12 (safeStorage name mismatch — preserve bundle identifier in every ad-hoc re-sign), Pitfall 10 (sessions API FD reads on macOS).

**Research flag:** Standard patterns apply — all changes use documented Electron APIs (`nativeTheme`, `app.getLoginItemSettings`, `open -R`).

---

### Phase Ordering Rationale

- Phase 0 before all else: the Electron invocation mechanism and auth token questions are binary blockers. A negative answer requires a strategy change, not just a code change.
- Phase 1 must precede Phase 2: `dirs.js` correctness is a prerequisite for any session to be stored and retrieved correctly; running Phase 2 tests against wrong paths generates misleading debugging output.
- Phase 2 before Phase 3: confirming a message round-trip validates the core value proposition. Polish features are not worth building if the fundamental session flow has a critical flaw.
- Linux port must remain unbroken throughout: every change is additive (`if REAL_PLATFORM === 'darwin'`) and the 215+ test suite catches regressions. Run tests after each Phase 1 change.

### Research Flags

Phases needing targeted investigation during planning:
- **Phase 0:** Electron binary invocation question (LOW confidence in ARCHITECTURE) — 30-minute empirical test: try `"/Applications/Claude.app/Contents/MacOS/Claude" /path/to/test.asar` and observe. Not a full research phase — a live test.
- **Phase 0:** CLAUDE_CODE_OAUTH_TOKEN in macOS spawn env — read `LocalAgentModeSessionManager` source in the extracted macOS asar. 1-hour code read.
- **Phase 1 (pre-implementation):** Session directory name — inspect macOS asar's session manager before writing `dirs.js`.

Phases with standard patterns (skip research phase):
- **Phase 1 (install workflow):** Fuse-flipping, asar repacking, ad-hoc re-signing — well-documented Electron patterns.
- **Phase 1 (code changes):** All five file changes are fully specified in ARCHITECTURE.md with exact line numbers and code patterns.
- **Phase 3:** All parity features use documented Electron APIs.

---

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Fuse states, asar structure, code signature, Electron version verified against live `/Applications/Claude.app` v1.569.0. One new dependency (`@electron/fuses`). |
| Features | HIGH (table stakes), MEDIUM (session dir naming) | 7 table-stakes features well-evidenced. Session directory name migration is MEDIUM — single GitHub issue, target version unconfirmed. |
| Architecture | HIGH (which files change), LOW (Electron invocation) | 5-file change inventory is directly code-verified. Electron binary invocation under hardened runtime is LOW confidence — needs empirical test. |
| Pitfalls | HIGH (code-traced), MEDIUM/LOW (auth) | 11 of 15 pitfalls directly traceable to specific code lines. Auth token presence on macOS is MEDIUM/LOW — behavioral, requires live test. |

**Overall confidence:** MEDIUM-HIGH. Code changes are well-bounded and fully specified. Two behavioral unknowns must be resolved empirically before Phase 2 planning is reliable.

### Gaps to Address

1. **Electron binary invocation on macOS under hardened runtime** (LOW confidence) — Resolve in Phase 0 with empirical test. If blocked, fallback is a separately-installed `electron` npm package. Do not plan Phase 1 install workflow until confirmed.

2. **`CLAUDE_CODE_OAUTH_TOKEN` in macOS `vm.spawn()` env vars** (MEDIUM/LOW confidence) — Read `LocalAgentModeSessionManager` source in macOS asar before Phase 2. If absent, a fallback token injection mechanism must be designed before session features.

3. **Session directory name for target Claude Desktop version** (MEDIUM confidence) — Check actual directory name in macOS asar's session manager before implementing `dirs.js` macOS branch. Pattern is the same regardless; only the constant changes.

4. **`disclaimer` quarantine status in current macOS build** — Run `xattr /Applications/Claude.app/Contents/Helpers/disclaimer` before Phase 2 testing. If quarantined, document the one-time `xattr -d com.apple.quarantine` step. Cannot be fixed programmatically due to macOS SIP.

5. **`enable-cowork.py` regex against macOS build** — After Phase 1 asar extraction, run the script in dry-run mode against the macOS `index.js` before committing the patch step. macOS build may have different minification patterns.

---

## Sources

### Primary (HIGH confidence)
- Direct inspection of `/Applications/Claude.app` (Claude Desktop v1.569.0, macOS 26.4) — fuse states, asar structure, code signature, Info.plist hash
- `@electron/fuses` fuse wire read on live Claude Desktop binary — EnableEmbeddedAsarIntegrityValidation ENABLED, OnlyLoadAppFromAsar ENABLED
- `@electron/asar` extraction of macOS app.asar — package.json main field, js/index.js entry point, index.pre.js content
- Internal codebase: `stubs/cowork/dirs.js`, `stubs/cowork/asar_adapter.js` (lines 6-31), `stubs/frame-fix/frame-fix-wrapper.js` (lines 319, 466, 527-576, 913, 1030, 1134), `stubs/@ant/claude-swift/js/index.js` (lines 191-247), `stubs/@ant/claude-native/index.js`, `stubs/cowork/sessions_api.js`
- [Electron Fuses documentation](https://www.electronjs.org/docs/latest/tutorial/fuses)
- [Electron ASAR Integrity documentation](https://www.electronjs.org/docs/latest/tutorial/asar-integrity)
- [Electron safeStorage docs](https://www.electronjs.org/docs/latest/api/safe-storage)
- [Claude Code setup docs](https://code.claude.com/docs/en/setup) — CLI install paths

### Secondary (MEDIUM confidence)
- [GitHub anthropics/claude-code #29373](https://github.com/anthropics/claude-code/issues/29373) — session directory migration to `claude-code-sessions` in v1.1.4498
- [GitHub anthropics/claude-code #30798](https://github.com/anthropics/claude-code/issues/30798) — disclaimer binary quarantine issue on macOS
- [lapcatsoftware.com App Management article](https://lapcatsoftware.com/articles/AppManagement.html) — TCC App Management on Ventura+
- [HackTricks: macOS Electron injection](https://hacktricks.wiki/en/macos-hardening/macos-security-and-privilege-escalation/macos-proces-abuse/macos-electron-applications-injection.html) — confirms fuse semantics
- [Electron issue #43233](https://github.com/electron/electron/issues/43233) — safeStorage Keychain name mismatch after re-sign
- [Electron issue #5626](https://github.com/electron/electron/issues/5626) — GUI app PATH restriction on macOS

### Tertiary (LOW confidence)
- ARCHITECTURE.md inference on Electron binary invocation under hardened runtime — needs empirical validation
- Behavioral assumption on `CLAUDE_CODE_OAUTH_TOKEN` in macOS spawn env — needs live test to confirm

---
*Research completed: 2026-04-15*
*Ready for roadmap: yes (pending Phase 0 empirical validation of two unknowns)*
