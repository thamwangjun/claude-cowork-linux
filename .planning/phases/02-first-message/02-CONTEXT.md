# Phase 2: First Message - Context

**Gathered:** 2026-06-24
**Status:** Ready for planning

<domain>
## Phase Boundary

A Cowork session on macOS successfully spawns the Claude Code CLI, passes authentication, and returns a visible response in the UI. Concretely: the CLI binary is found at boot, a message sent from the UI produces a CLI response that is not silently dropped, and auth succeeds without 401 errors.

Requirements in scope: PROC-01, PROC-02, PROC-03, PLAT-02, PLAT-03.

Phase 1 empirical findings have de-risked PROC-02 (`CLAUDE_CODE_OAUTH_TOKEN` confirmed present in macOS `vm.spawn()` env at `index.js:529`) and PROC-03 (`enable-cowork.py` confirmed to match and patch macOS asar — not a no-op). The remaining work is targeted code changes in three files plus a live empirical gate.

</domain>

<decisions>
## Implementation Decisions

### macOS Binary Discovery (PROC-01)

- **D-01:** `resolveClaudeBinaryPath()` adds a macOS candidates array (separate from `linuxCandidates`, branched by `REAL_PLATFORM === 'darwin'`). Discovery order:
  1. `/opt/homebrew/bin/claude` — Apple Silicon Homebrew (primary)
  2. `/usr/local/bin/claude` — Intel Homebrew
  3. `~/.local/bin/claude` — npm global / manual install
  4. `~/.local/share/mise/shims/claude` — mise version manager
  5. `~/.asdf/shims/claude` — asdf version manager
  6. Fall back to `'claude'` (PATH lookup) — same behavior as Linux

- **D-02:** Fallback is PATH lookup (`return 'claude'`), not a hard fail. Consistent with existing Linux behavior. If PATH is not inherited from Dock and no candidate is found, the spawn will fail with ENOENT, which surfaces in the trace log as a usable error message.

- **D-03:** `CLAUDE_CODE_PATH` env var override remains available as an escape hatch for non-standard installs — the existing check at line ~198 (`if (process.env.CLAUDE_CODE_PATH)`) is kept and applies to both Linux and macOS.

### URL Opener (PLAT-03)

- **D-04:** `stubs/@ant/claude-native/index.js` `AuthRequest.start()` uses a platform-branch:
  - `darwin`: `execFile('open', [url], callback)`
  - `linux`: `execFile('xdg-open', [url], callback)` (unchanged)
  - Branch on `REAL_PLATFORM` (not `process.platform`, which is spoofed to `'darwin'`). Use the `REAL_PLATFORM` value from `process.env.REAL_PLATFORM` or the module-scope capture pattern already established in the codebase.

- **D-05:** No Electron `shell.openExternal()` — keeps `claude-native` as a pure Node.js file with no Electron import dependency.

### forwardEvent / NO_MITM_PROXY (PLAT-02)

- **D-06:** Add `const NO_MITM_PROXY = true;` in `frame-fix-wrapper.js` near the top (after `REAL_PLATFORM` capture). Update the `forwardEvent` comment block to say "runs when `NO_MITM_PROXY` is true (i.e., no VM proxy in path)" rather than "On Linux there's no proxy". No behavioral change — the IIFE remains unconditional; the constant is semantic documentation.

- **D-07:** No platform guard wrapping the `patchBridgeForwardEvent()` IIFE. In our codebase `NO_MITM_PROXY` is always `true` — a gate would be dead code.

- **D-08:** The forwardEvent patch logic is assumed to work as-is on the macOS asar. The existing success log at line 218 (`[bridge-patch] forwardEvent patched on sessions-bridge instance`) is the canary. If macOS asar uses a different bridge structure and the subscription never fires, `patched` stays `false` and the original behavior runs — this will show up as missing responses in the UI and is diagnosable.

### Phase Structure

- **D-09** [informational]: One plan: `02-01-PLAN.md`. All three code changes (binary candidates, URL opener, `NO_MITM_PROXY` constant) made atomically, then a live first-message empirical gate as acceptance criterion.

- **D-10:** Live empirical gate required (matches Phase 1 validation-first discipline). The plan does not close until the developer has confirmed: CLI binary resolved in trace log, message sent from UI, visible response returned, no 401 in logs. This simultaneously validates PROC-02 and PROC-03 in a live session.

### Already Decided (Phase 1 carry-forward)

- `REAL_PLATFORM` is the authoritative platform identifier — `process.platform` is spoofed to `'darwin'` and must not be used for platform guards.
- `CLAUDE_CODE_OAUTH_TOKEN` passthrough: no changes needed — env_filter.js already passes it through untouched on both platforms.
- `enable-cowork.py` stays in `install-macos.sh` — verified as live patch in Phase 1.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project planning docs
- `.planning/PROJECT.md` — constraints (Node-only stubs, additive/platform-conditional, no new asar patch categories), auth invariant, key decisions.
- `.planning/REQUIREMENTS.md` — PROC-01, PROC-02, PROC-03, PLAT-02, PLAT-03 acceptance text and traceability.
- `.planning/ROADMAP.md` § Phase 2 — goal and 5 success criteria.

### Phase 1 empirical findings (HIGH confidence)
- `CLAUDE.md` § "Phase 1 empirical findings" — PROC-02 token confirmed present, PROC-03 enable-cowork patch confirmed live, enable-cowork gate function name.
- `CLAUDE.md` § "Critical: Auth Flow" — DO NOT inject `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` must pass through untouched.
- `.planning/phases/01-install-foundation/01-01-SUMMARY.md` — PROC-02 de-risk detail, OAuth token at `index.js:529`.

### Primary source files to change
- `stubs/@ant/claude-swift/js/index.js:175-231` — `resolveClaudeBinaryPath()`: add macOS candidates branch (D-01/D-02/D-03).
- `stubs/@ant/claude-native/index.js:132-136` — `AuthRequest.start()`: platform-branch `open` vs `xdg-open` (D-04/D-05).
- `stubs/frame-fix/frame-fix-wrapper.js:146-224` — `patchBridgeForwardEvent()` and surrounding comments: add `NO_MITM_PROXY` constant, update comment (D-06/D-07/D-08).

### Reference implementations
- `stubs/frame-fix/frame-fix-wrapper.js:1-10` — `REAL_PLATFORM` capture pattern (line 532 in current file): the established idiom for reading platform before spoofing.
- `stubs/cowork/dirs.js` — macOS/Linux platform branching patterns from Phase 1.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `resolveClaudeBinaryPath()` (`stubs/@ant/claude-swift/js/index.js:175`): already has the right structure — `claude-code-vm` roots first, then env override, then candidate list, then PATH fallback. macOS branch adds a parallel candidate array before the fallback.
- `REAL_PLATFORM` pattern: established in `frame-fix-wrapper.js` (captured at line 532 before spoofing), used in `dirs.js`, `sessions_api.js`, `session_orchestrator.js`. Same pattern for `claude-native`.

### Established Patterns
- All platform branches use `REAL_PLATFORM === 'darwin'` (not `process.platform` which is spoofed). Every new branch must follow this.
- Argument arrays for all spawned commands — never string interpolation (security constraint from CLAUDE.md).
- `trace()` for debug logging; `redactForLogs()` wrapping anything that could be a credential.
- Auth token values (`CLAUDE_CODE_OAUTH_TOKEN`) are never logged unredacted — no changes to env filtering.

### Integration Points
- `resolveClaudeBinaryPath()` return value goes directly to `child_process.spawn()` as the command — must be a string path or `'claude'`.
- `AuthRequest.start()` is called by the asar's OAuth flow — the stub only opens the URL; it never sees or stores the token.
- `NO_MITM_PROXY` constant sits at module scope in `frame-fix-wrapper.js`; no export needed.

</code_context>

<specifics>
## Specific Ideas

- Homebrew-first ordering for macOS binary candidates (Apple Silicon `/opt/homebrew` before Intel `/usr/local`) — covers the most common developer setup first.
- Same PATH fallback behavior as Linux — no hard fail, predictable degradation.
- `NO_MITM_PROXY` is documentation-only; gating it would be dead code.
- Live empirical gate matches Phase 1's discipline — plan doesn't close until a real message round-trip is observed.

</specifics>

<deferred>
## Deferred Ideas

- **revealInFinder on macOS (`open -R`)** — `claude-native/index.js:175-195` also uses `xdg-open` for file reveal. This is Phase 3 scope (FEAT-01). The `open -R` approach and Finder reveal behavior should be discussed in Phase 3 context.
- **Volta version manager** (`~/.volta/bin/claude`) — came up in codebase scan; not requested. Add if needed, or use `CLAUDE_CODE_PATH` override.

None — discussion stayed within phase scope for the Phase 3 deferral above.

</deferred>

---

*Phase: 2-first-message*
*Context gathered: 2026-06-24*
