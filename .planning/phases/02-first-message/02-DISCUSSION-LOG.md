# Phase 2: First Message - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-24
**Phase:** 2-first-message
**Areas discussed:** macOS binary discovery, URL opener approach (PLAT-03), forwardEvent / NO_MITM_PROXY (PLAT-02), Phase 2 plan shape

---

## macOS Binary Discovery

| Option | Description | Selected |
|--------|-------------|----------|
| Homebrew-first | /opt/homebrew (Apple Silicon) → /usr/local (Intel) → ~/.local/bin → mise/asdf shims → PATH fallback | ✓ |
| CLAUDE_CODE_PATH-first | Check env var first, then Homebrew, then fallback | |
| Let Claude decide | Same as Homebrew-first | |

**User's choice:** Homebrew-first

---

### Binary fallback behavior

| Option | Description | Selected |
|--------|-------------|----------|
| Fall back to 'claude' (PATH lookup) | Same as Linux behavior | ✓ |
| Log a clear error, then fall back | trace() listing what was tried, then return 'claude' | |
| Throw / return null (hard fail) | Force CLAUDE_CODE_PATH set | |

**User's choice:** Fall back to 'claude' — same as Linux

---

### Version manager shims

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, include mise and asdf shims | ~/.local/share/mise/shims/claude + ~/.asdf/shims/claude | ✓ |
| No, Homebrew + ~/.local/bin is enough | Short list; users with mise/asdf use CLAUDE_CODE_PATH | |

**User's choice:** Yes — include mise and asdf shims

---

## URL Opener Approach (PLAT-03)

| Option | Description | Selected |
|--------|-------------|----------|
| Platform-branch execFile | execFile('open', url) on darwin, execFile('xdg-open', url) on linux | ✓ |
| Electron shell.openExternal() | Cross-platform Electron API, adds electron import to claude-native | |
| Let Claude decide | Same as platform-branch execFile | |

**User's choice:** Platform-branch execFile
**Notes:** User asked what the original Claude.app macOS does — explained that it uses Swift NSWorkspace under the hood (Electron equivalent: `shell.openExternal()`). User chose platform-branch to avoid adding an Electron dependency to the Node-only claude-native stub.

---

## forwardEvent / NO_MITM_PROXY (PLAT-02)

### Scope of NO_MITM_PROXY

| Option | Description | Selected |
|--------|-------------|----------|
| Semantic constant only | const NO_MITM_PROXY = true + comment update, no behavioral change | ✓ |
| Gate the patch behind the constant | if (NO_MITM_PROXY) wraps the IIFE — same behavior since always true | |
| Let Claude decide | Semantic constant (option 1) | |

**User's choice:** Semantic constant only — documentation, not a gate

---

### macOS-specific forwardEvent changes

| Option | Description | Selected |
|--------|-------------|----------|
| Assume it works as-is — verify on first test run | Existing line 218 log is the canary | ✓ |
| Add a canary log on patch success/failure | Already exists at line 218 | |

**User's choice:** Assume as-is — verify empirically

---

## Phase 2 Plan Shape

### Plan structure

| Option | Description | Selected |
|--------|-------------|----------|
| One plan | 02-01-PLAN.md: all 3 code changes + live first-message gate | ✓ |
| Two plans | Code changes plan, then live test plan separately | |
| Let Claude decide | One plan | |

**User's choice:** One plan

---

### Live empirical gate

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — human-verify gate required | Plan doesn't close until CLI resolved + message sent + response visible + no 401 | ✓ |
| No — code changes + tests sufficient | Live validation happens organically | |

**User's choice:** Yes — live gate required, matching Phase 1 validation-first discipline

---

## Claude's Discretion

- Candidate list ordering within the macOS branch — ordered by prevalence (ARM Homebrew first)
- Whether to add `CLAUDE_CODE_PATH` check before macOS candidates or reuse the existing check — reuse existing (already platform-agnostic)
- Exact placement of `NO_MITM_PROXY` constant in frame-fix-wrapper.js

## Deferred Ideas

- **revealInFinder macOS `open -R`** — Phase 3 (FEAT-01). The `claude-native` file reveal using `xdg-open` also needs a macOS branch, but that's Part of the Parity phase.
- **Volta version manager shim** (`~/.volta/bin/claude`) — not requested; available via `CLAUDE_CODE_PATH` override if needed.
