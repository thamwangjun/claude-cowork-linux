# Phase 1: Install & Foundation - Context

**Gathered:** 2026-04-16
**Status:** Ready for planning

<domain>
## Phase Boundary

macOS Claude Desktop launches with our JS stub loaded, session storage routed to correct macOS paths, and no Linux-specific code paths crashing on launch. Does NOT include spawning the CLI or sending a Cowork message — that is Phase 2.

Requirements in scope: INST-01, INST-02, INST-03, INST-04, INST-05, INST-06, PATH-01, PATH-02, PATH-03, PLAT-01, PLAT-04.

</domain>

<decisions>
## Implementation Decisions

### macOS Session Directory Name (PATH-03)
- **D-01:** `dirs.js` macOS branch uses `LocalAgentModeSessions` (camel-case, no hyphens) as the session subdirectory under `~/Library/Application Support/Claude/` — matching the name already known from the `asar_adapter.js` Linux→macOS translation alias.
- **D-02:** Plan to verify and update after the first test run. If macOS actually uses a different name, one constant changes in `dirs.js`. No runtime detection logic.

### Launch Script Design (INST-06)
- **D-03:** Create a separate `launch-macos.sh` script that mirrors `launch.sh` structure but omits Wayland/Ozone flags, `--password-store`, and Linux-specific asar packing paths. Points to the macOS asar location (`/Applications/Claude.app/Contents/Resources/app.asar`).
- **D-04:** Existing `launch.sh` is not modified — macOS additions are strictly additive.

### frame-fix-wrapper Platform Guards (PLAT-01)
- **D-05:** Guard behind `REAL_PLATFORM === 'linux'`:
  - TMPDIR fix and `os.tmpdir()` patch (EXDEV cross-filesystem issue doesn't apply on macOS)
  - Disclaimer binary creation (real macOS Claude.app already ships `Helpers/disclaimer`)
  - Graceful-quit `window-all-closed` handler (macOS handles dock convention natively; we won't be spoofing darwin)
  - Global shortcut default override to `Ctrl+Alt+Space` (Alt+Space is fine on real macOS)
- **D-06:** Keep VM bundle marker creation (fake `rootfs.img`, `vmlinux`, `config.json`, etc.) on macOS — the macOS asar also checks for a VM bundle and must not attempt a real download.
- **D-07:** VM bundle path on macOS: use `DIRS.claudeVmBundlesDir` which will resolve via the macOS `dirs.js` branch (no hardcoding of Linux XDG paths).

### sessions_api.js FD Bounds Check (PLAT-04)
- **D-08:** Replace `/proc/self/fd/{fd}` with platform-conditional path:
  - Linux: `/proc/self/fd/{fd}` (existing)
  - macOS: `/dev/fd/{fd}` (equivalent macOS path)
  - One-line conditional: `process.platform === 'darwin' ? '/dev/fd/' : '/proc/self/fd/'`

### asar_adapter.js Path Aliases (PATH-02)
- **D-09:** `DEFAULT_FILESYSTEM_PATH_ALIASES` must be disabled (empty array) when `REAL_PLATFORM === 'darwin'`. On macOS, the asar naturally constructs `~/Library/Application Support/Claude/LocalAgentModeSessions` — which IS the correct path. The alias would translate it to a non-existent XDG path.

### dirs.js macOS Paths (PATH-01)
- **D-10:** `createDirs()` returns `~/Library/Application Support/Claude` as `claudeConfigRoot` when `process.platform === 'darwin'`. All downstream paths (sessions base, local agent root) derive from this root. XDG env vars (`XDG_CONFIG_HOME`, etc.) are ignored on macOS.

### install-macos.sh Structure (INST-01 through INST-05)
- **D-11:** Separate `install-macos.sh` script (new file, not modifying `install.sh`). Applies macOS-specific install steps:
  1. Disable Electron fuses (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`) using `@electron/fuses` npm package
  2. Repack `app.asar` with macOS patches only (entry-point redirect + stub replacement; skip titlebar removal and resource-path patch)
  3. Update `ElectronAsarIntegrity` hash in `Info.plist`
  4. Ad-hoc re-sign via `codesign --force --deep --sign -`
  5. Remove quarantine xattr via `xattr -dr com.apple.quarantine Claude.app`
- **D-12:** Target app at `/Applications/Claude.app` (standard macOS install location).

### Claude's Discretion
- Exact `@electron/fuses` API calls and fuse flag names (look up current package API)
- Whether `Info.plist` hash update uses Python or a shell one-liner
- `codesign` exact flags beyond `--force --deep --sign -`
- How to handle the case where Claude.app is not at `/Applications/Claude.app` (error message vs detection)

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Requirements
- `.planning/REQUIREMENTS.md` — Full requirement specs for INST-01 through INST-06, PATH-01 through PATH-03, PLAT-01, PLAT-04 with acceptance criteria

### Project constraints
- `.planning/PROJECT.md` — Key constraints: Node.js stubs only (no compiled native), must not break Linux, only 4 established patch categories in asar

### Existing code to modify
- `stubs/cowork/dirs.js` — Add macOS `~/Library/Application Support/Claude` branch in `createDirs()`
- `stubs/cowork/asar_adapter.js` — Disable `DEFAULT_FILESYSTEM_PATH_ALIASES` when `REAL_PLATFORM === 'darwin'`
- `stubs/cowork/sessions_api.js` — Replace `/proc/self/fd/` with platform-conditional FD path (line ~163)
- `stubs/frame-fix/frame-fix-wrapper.js` — Add `REAL_PLATFORM === 'linux'` guards around TMPDIR fix, disclaimer creation, graceful-quit, global shortcut override (section 0, lines ~460–580 and ~780–808)

### New files to create
- `install-macos.sh` — macOS install script
- `launch-macos.sh` — macOS launch script

### CLAUDE.md architecture sections
- `CLAUDE.md` §"Patch Application Workflow" — The 4 established patch categories; macOS uses only entry-point + stub replacement
- `CLAUDE.md` §"Critical: Auth Flow" — Must not inject ANTHROPIC_AUTH_TOKEN; relevant for Phase 2 but worth reading before touching spawn code

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `stubs/cowork/dirs.js` `createDirs()`: already structured as a factory returning all paths — add macOS conditional at the top, branch on `process.platform`
- `stubs/frame-fix/frame-fix-wrapper.js` `REAL_PLATFORM`: already captured at line 465 (`const REAL_PLATFORM = process.platform`) — use this constant for all guards
- `stubs/cowork/asar_adapter.js` `DEFAULT_FILESYSTEM_PATH_ALIASES`: already an array constant, already exported — add a platform check before it's used in the adapter factory
- `install.sh` and `launch.sh`: reference implementations for the macOS equivalents; copy structure, remove Linux-only flags, substitute macOS paths

### Established Patterns
- Platform checks use `REAL_PLATFORM` (not `process.platform` directly) in `frame-fix-wrapper.js` — follow this pattern for all new guards
- Factory functions (`createDirs()`, `createSessionStore()`) return plain objects — no class instantiation
- Security: spawned commands use argument arrays, never string interpolation — maintain this in `install-macos.sh` where shell commands are invoked
- `trace()` for debug logging, `console.log` for normal output, auth values always redacted via `redactForLogs()`

### Integration Points
- `dirs.js` `claudeConfigRoot` feeds into `claudeLocalAgentRoot` → `claudeSessionsBase` → all session path derivations. Getting `claudeConfigRoot` right on macOS unlocks correct paths throughout.
- `asar_adapter.js` `DEFAULT_FILESYSTEM_PATH_ALIASES` is consumed in the adapter factory's path translation pipeline — disabling it on darwin requires checking `REAL_PLATFORM` at factory creation time, not at call site.
- `sessions_api.js` FD check is a single read call — the fix is surgical (one conditional on the path prefix).

</code_context>

<specifics>
## Specific Ideas

- No specific references beyond the requirements. Open to standard approaches for `codesign` and `@electron/fuses` usage.

</specifics>

<deferred>
## Deferred Ideas

- `launch-macos.sh` auto-detection of Claude.app location (not at `/Applications/`) — future enhancement
- `UPDATE-01`: `install-macos.sh` detecting Squirrel auto-updater overwrites — v2 requirement, out of scope for Phase 1
- `MACOS-03`: `--no-sandbox` flag validation — v2 requirement

</deferred>

---

*Phase: 01-install-foundation*
*Context gathered: 2026-04-16*
