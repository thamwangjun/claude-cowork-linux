# Phase 1: Install & Foundation - Context

**Gathered:** 2026-06-24
**Status:** Ready for planning

<domain>
## Phase Boundary

macOS Claude Desktop launches with our JS stub loaded, session storage routed to the correct macOS paths (`~/Library/Application Support/Claude`), and no Linux-specific code paths crashing on launch. Delivers a clean, patched, launchable `Claude.app` on macOS — not yet a working Cowork message round-trip (that is Phase 2).

Requirements in scope: INST-01..06, PATH-01..03, PLAT-01, PLAT-04.

</domain>

<decisions>
## Implementation Decisions

### Patched app location & launch UX
- **D-01:** The patched bundle lives at `~/Applications/Claude.app`. `install-macos.sh` copies the official `/Applications/Claude.app` to `~/Applications/`, patches the copy, and re-signs it there. The official `/Applications/Claude.app` is left untouched.
- **D-02:** Launch is via normal macOS affordances (Spotlight / Dock / `open -a`), like any installed app — not script-only. `launch-macos.sh` exists primarily for the dev/test loop and the auto-update warning check (D-08), not as the only entry point.
- **D-03 [informational]:** Rationale for D-01/D-02: `~/Applications` is user-writable, so the App Management TCC gate (Pitfall 1) never fires — no permission grant required. Keeps the official copy as a clean fallback. (No separate implementation tracking — verified implicitly by D-01's copy-to-`~/Applications` step.)

### Script structure (macOS vs unified)
- **D-04:** New, separate `install-macos.sh` and `launch-macos.sh`. The existing Linux `install.sh` / `launch.sh` are left untouched.
- **D-05:** Rationale: the macOS bundle workflow (fuse-flip in the Framework binary, copy-to-`~/Applications`, asar repack, `Info.plist` hash update, `codesign --force --deep --sign -`, `xattr -dr com.apple.quarantine`) is fundamentally different from the Linux electron+asar-cache approach. Sharing buys little and risks breaking the working Linux path. No shared-helper refactor of `install.sh` in this phase.

### Empirical-unknowns gate (Phase 0 folded in)
- **D-06:** Phase 1 begins with an upfront validation gate before the full install workflow is built. The plan must order work so the two binary blockers are confirmed first:
  1. Flip the two fuses (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`) on a copied bundle, repack a (possibly no-op) asar, update the `Info.plist` hash, ad-hoc re-sign, and confirm the bundle actually launches under its hardened runtime.
  2. Read `LocalAgentModeSessionManager` in the extracted macOS asar to confirm whether `CLAUDE_CODE_OAUTH_TOKEN` is present in `vm.spawn()` env vars (this is a Phase 2 gate, but the read is cheap and de-risks now).
- **D-07:** Only after both checks pass is the full `install-macos.sh` design locked. If the launch check fails, fall back to a separately-installed `electron` binary; if the token is absent, flag it loudly for Phase 2 auth design (do not build session features assuming it's present).

### Auto-update / re-patch resilience
- **D-08:** v1 scope = detect-and-warn on launch. `launch-macos.sh` cheaply checks that the patched `~/Applications/Claude.app` still has our stubs present and a valid ad-hoc signature; if not, it prints a clear "patches missing — re-run `install-macos.sh`" warning, then launches.
- **D-09:** Full automatic re-patch detection (UPDATE-01) stays deferred to v2. Do NOT disable the Squirrel updater in this phase (too invasive). Note: since we patch the `~/Applications` copy and leave `/Applications` untouched, Squirrel updates the official copy and leaves ours stale rather than overwriting it — the warning surfaces version drift.

### Claude's Discretion
- Platform detection mechanism inside the stubs (`REAL_PLATFORM` semantic flag vs `process.platform`) — researcher/planner choose, but note `frame-fix-wrapper.js` spoofs `process.platform` to `darwin`, so `REAL_PLATFORM` is the correct semantic for "am I actually on macOS".
- Exact `dirs.js` branch shape and which cowork-specific dirs stay XDG vs move under `~/Library/Application Support` — follow research ARCHITECTURE.md guidance.
- Session directory name constant (`local-agent-mode-sessions` vs `claude-code-sessions`, PATH-03) — must be empirically verified by inspecting the macOS asar's session manager before writing the `dirs.js` constant. Pattern is identical regardless; only the constant changes.
- Whether the `enable-cowork.py` patch is a no-op on the macOS build — run it in dry-run against the extracted macOS `index.js` and confirm before committing the patch step (Pitfall 15).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project planning docs
- `.planning/PROJECT.md` — project intent, constraints (Node-only stubs, additive/platform-conditional, no new asar patch categories), key decisions.
- `.planning/REQUIREMENTS.md` — INST-01..06, PATH-01..03, PLAT-01, PLAT-04 acceptance text and traceability.
- `.planning/ROADMAP.md` § Phase 1 — goal and success criteria (5 must-be-TRUE items).

### Research (HIGH confidence, verified against live Claude Desktop v1.569.0 / macOS 26.4)
- `.planning/research/SUMMARY.md` — executive summary, install sequence, 5-file change inventory, phase ordering rationale.
- `.planning/research/PITFALLS.md` — 15 pitfalls; Phase 1 ones: 1 (TCC), 2 (Gatekeeper re-sign), 3 (integrity fuse), 5 (disclaimer overwrite), 8 (XDG vs macOS paths), 9 (/sessions symlink base), 11 (asar_adapter alias inversion), 13 (window-all-closed), 14 (Wayland flags), 15 (enable-cowork.py regex).
- `.planning/research/ARCHITECTURE.md` — file-by-file change spec with line references.
- `.planning/research/STACK.md`, `.planning/research/FEATURES.md` — tooling (`@electron/fuses` ^1.8.0 new dep) and feature inventory.

### Codebase
- `CLAUDE.md` — architecture overview, patch workflow, auth flow (DO NOT inject `ANTHROPIC_AUTH_TOKEN`), debugging guide.
- `stubs/cowork/dirs.js` — primary file for macOS path branch (PATH-01, PATH-03).
- `stubs/cowork/asar_adapter.js` — `DEFAULT_FILESYSTEM_PATH_ALIASES` to gate behind Linux (PATH-02).
- `stubs/frame-fix/frame-fix-wrapper.js` — disclaimer creation + `window-all-closed` guards behind `REAL_PLATFORM === 'linux'` (PLAT-01).
- `stubs/cowork/sessions_api.js` — `/proc/self/fd` guard for macOS (PLAT-04).
- `install.sh`, `launch.sh` — Linux reference scripts (leave untouched; model the new macOS scripts on their structure).
- `.planning/codebase/CONCERNS.md`, `.planning/codebase/ARCHITECTURE.md` — known issues and existing structure.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `install.sh` / `launch.sh`: structural templates (dependency checks, asar extract/pack, stub baking, enable-cowork.py invocation) to adapt — not modify — for the macOS variants.
- `enable-cowork.py`: platform-neutral AST patch; reuse as-is (verify dry-run on macOS build).
- `frame-fix-wrapper.js` existing `REAL_PLATFORM` pattern: the established idiom for platform guards — extend it, don't invent a new mechanism.

### Established Patterns
- Runtime platform branching (`REAL_PLATFORM === 'darwin' | 'linux'`) inside affected files, not parallel platform files. All changes additive/conditional so the Linux 215+ test suite stays green.
- Only the 4 established asar patch categories may be applied; macOS skips titlebar and resource-path patches, keeps entry-point redirect + stub replacement (INST-02).
- All dir paths derive from `createDirs()` in `dirs.js` — fixing it correctly cascades to `/sessions` base and asar_adapter alias.

### Integration Points
- macOS asar extracted to `macos-app-extracted/` (separate from Linux `linux-app-extracted/`), sourced from `~/Applications/Claude.app/Contents/Resources/app.asar` after copy.
- Fuse flip targets the Framework binary inside the bundle; re-sign + plist hash + quarantine removal must run after every repack.

</code_context>

<specifics>
## Specific Ideas

- "Copy to ~/Applications, leave /Applications official copy untouched" — the user wants a clean separation, with the patched app behaving like a normal installed app (Spotlight/Dock).
- Validation-first ordering: the user explicitly wants the fuse-flip-launches and OAuth-token checks proven before sinking effort into the full install workflow.
- Warning UX: launch script should actively tell the user when patches are missing rather than failing silently.

</specifics>

<deferred>
## Deferred Ideas

- **UPDATE-01 (v2):** Automatic detection + re-application of patches after Squirrel overwrites the bundle. v1 only warns.
- **Disabling the Squirrel auto-updater:** considered, rejected for v1 as too invasive to the bundle.
- **Shared install-script helper library** (`lib/patch-common.sh`): considered, deferred — would require refactoring the working Linux `install.sh`; revisit only if macOS/Linux scripts drift painfully.
- **macOS native features** (MACOS-01 login items, MACOS-02 dock badge, MACOS-03 `--no-sandbox` removal): v2, per REQUIREMENTS.md.

</deferred>

---

*Phase: 1-install-foundation*
*Context gathered: 2026-06-24*
