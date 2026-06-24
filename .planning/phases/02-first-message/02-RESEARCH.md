# Phase 2: First Message - Research

**Researched:** 2026-06-24
**Domain:** macOS platform compatibility — binary discovery, URL opener, bridge event forwarding
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**D-01:** `resolveClaudeBinaryPath()` adds a macOS candidates array (separate from `linuxCandidates`, branched by `REAL_PLATFORM === 'darwin'`). Discovery order:
  1. `/opt/homebrew/bin/claude` — Apple Silicon Homebrew (primary)
  2. `/usr/local/bin/claude` — Intel Homebrew
  3. `~/.local/bin/claude` — npm global / manual install
  4. `~/.local/share/mise/shims/claude` — mise version manager
  5. `~/.asdf/shims/claude` — asdf version manager
  6. Fall back to `'claude'` (PATH lookup) — same behavior as Linux

**D-02:** Fallback is PATH lookup (`return 'claude'`), not a hard fail. Consistent with existing Linux behavior.

**D-03:** `CLAUDE_CODE_PATH` env var override remains available as an escape hatch — the existing check at line ~198 is kept and applies to both Linux and macOS.

**D-04:** `stubs/@ant/claude-native/index.js` `AuthRequest.start()` uses a platform-branch:
  - `darwin`: `execFile('open', [url], callback)`
  - `linux`: `execFile('xdg-open', [url], callback)` (unchanged)
  - Branch on `REAL_PLATFORM` (not `process.platform`, which is spoofed to `'darwin'`).

**D-05:** No Electron `shell.openExternal()` — keeps `claude-native` as a pure Node.js file with no Electron import dependency.

**D-06:** Add `const NO_MITM_PROXY = true;` in `frame-fix-wrapper.js` near the top (after `REAL_PLATFORM` capture). Update the `forwardEvent` comment block to say "runs when `NO_MITM_PROXY` is true (i.e., no VM proxy in path)" rather than "On Linux there's no proxy". No behavioral change.

**D-07:** No platform guard wrapping the `patchBridgeForwardEvent()` IIFE. `NO_MITM_PROXY` is always `true` — a gate would be dead code.

**D-08:** The forwardEvent patch logic is assumed to work as-is on the macOS asar. The existing success log `[bridge-patch] forwardEvent patched on sessions-bridge instance` is the canary.

**D-09:** One plan: `02-01-PLAN.md`. All three code changes (binary candidates, URL opener, `NO_MITM_PROXY` constant) made atomically, then a live first-message empirical gate as acceptance criterion.

**D-10:** Live empirical gate required. The plan does not close until the developer has confirmed: CLI binary resolved in trace log, message sent from UI, visible response returned, no 401 in logs.

### Claude's Discretion

None specified — all decisions are locked.

### Deferred Ideas (OUT OF SCOPE)

- **revealInFinder on macOS (`open -R`)** — Phase 3 scope (FEAT-01).
- **Volta version manager** (`~/.volta/bin/claude`) — use `CLAUDE_CODE_PATH` override if needed.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PROC-01 | `resolveClaudeBinaryPath()` includes macOS Homebrew candidates for Dock-launched Electron | Codebase analysis: function at index.js:175 already has correct structure; macOS branch requires parallel candidate array before PATH fallback |
| PROC-02 | `CLAUDE_CODE_OAUTH_TOKEN` presence in macOS `vm.spawn()` env vars verified and documented | Phase 1 empirical gate confirmed token present at index.js:529; live test in Phase 2 gate finalizes documentation |
| PROC-03 | `enable-cowork.py` patch applied to macOS asar during install | Phase 1 empirical gate confirmed patch is live and non-no-op; no code change required for Phase 2 |
| PLAT-02 | `frame-fix-wrapper.js` bridge `forwardEvent` platform check replaced with semantic `NO_MITM_PROXY` flag | Documentation/semantic change only; `NO_MITM_PROXY = true` constant + comment reword |
| PLAT-03 | `claude-native/index.js` uses `open` on darwin instead of `xdg-open` | Platform branch on `REAL_PLATFORM` in `AuthRequest.start()`; requires safe `REAL_PLATFORM` access pattern in stubs loaded after platform spoofing |
</phase_requirements>

---

## Summary

Phase 2 is a targeted code-modification phase with three distinct changes across three files, followed by a live empirical gate. No new libraries, no new architecture, no schema changes. All decisions are locked from the CONTEXT.md discussion.

The primary technical challenge is platform detection in stubs that are loaded **after** `frame-fix-wrapper.js` installs its `process.platform` spoof (line 748 in frame-fix-wrapper). At that point, reading `process.platform` anywhere in `claude-native/index.js` or `claude-swift/js/index.js` returns `'darwin'` on all platforms — not the real OS. The established safe pattern is the injectable `options.platform` approach used in `dirs.js`, but that requires a caller to pass the option. For module-level constants (like the `REAL_PLATFORM` used in the URL opener branch), the cleanest mechanism is `global.__coworkRealPlatform`, set in `frame-fix-wrapper.js` immediately after the canonical `const REAL_PLATFORM = process.platform` declaration at line 532 — before the spoof getter is installed.

The `patchBridgeForwardEvent()` change is semantic only: the IIFE behavior is identical on macOS and Linux (both need result/stream_event forwarded because neither has a MITM proxy), so the existing code is already correct. The change is to replace the Linux-specific comment with a `NO_MITM_PROXY` constant that makes the intent clear on both platforms.

**Primary recommendation:** Add `global.__coworkRealPlatform = REAL_PLATFORM;` immediately after line 532 in `frame-fix-wrapper.js`, then read it in `claude-native/index.js` as `const REAL_PLATFORM = global.__coworkRealPlatform || process.platform;`. This gives the URL-opener branch a safe, pre-spoof platform value.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| CLI binary discovery | JS Stub (`claude-swift/js/index.js`) | — | `resolveClaudeBinaryPath()` lives here; result goes directly to `child_process.spawn()` |
| Auth URL opening | JS Stub (`claude-native/index.js`) | — | `AuthRequest.start()` opens the OAuth browser URL; stub-only, no Electron dependency |
| Bridge event forwarding | JS Wrapper (`frame-fix-wrapper.js`) | — | `patchBridgeForwardEvent()` IIFE patches the sessions-bridge instance at load time |
| Platform detection (pre-spoof) | JS Wrapper (`frame-fix-wrapper.js`) | — | `REAL_PLATFORM = process.platform` at line 532 is the authoritative capture; all stubs must read from this |
| Live empirical gate | Host OS (manual) | — | First-message round-trip must be confirmed by the developer on the macOS hardware |

---

## Standard Stack

### Core (no new dependencies — this phase is code-only)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `child_process` (Node built-in) | Node.js built-in | `execFile('open', ...)` for macOS URL opening | Security constraint: argument arrays, never string interpolation; already used throughout |
| `fs` (Node built-in) | Node.js built-in | `existsSync()` candidate path probing | Already used in `resolveClaudeBinaryPath()` |

No external packages are installed in this phase.

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `execFile('open', [url])` | `shell.openExternal(url)` | D-05 rejects `shell.openExternal` — it adds an Electron import to a pure Node.js file |
| `global.__coworkRealPlatform` | `process.env.REAL_PLATFORM` | Env var approach works but is less idiomatic; global is already the established pattern (`global.__coworkDirs`, `global.__coworkDirs` etc.) |

---

## Package Legitimacy Audit

No external packages installed in this phase. This section is not applicable.

---

## Architecture Patterns

### System Architecture Diagram

```
frame-fix-wrapper.js (loads first, before asar main)
  │
  ├── line 532: const REAL_PLATFORM = process.platform  ← safe capture
  ├── line 534: const DIRS = createDirs()               ← dirs.js uses real platform
  ├── line 571: global.__coworkDirs = DIRS
  ├── [NEW]    global.__coworkRealPlatform = REAL_PLATFORM  ← expose for late-loaded stubs
  ├── line 748: process.platform getter installed (spoofs 'darwin')  ← spoof begins
  └── line 156: patchBridgeForwardEvent() IIFE          ← [CHANGE: NO_MITM_PROXY constant + comment]
        │  Intercepts EventEmitter.on('remote_session_start')
        │  Patches forwardEvent to POST result/stream_event via transport
        └── Works identically on macOS and Linux (neither has MITM proxy)

ipc-handler-setup.js (loaded by asar after frame-fix)
  └── require('@ant/claude-swift') → stubs/@ant/claude-swift/js/index.js
        │  process.platform === 'darwin' at this point (spoofed)
        ├── resolveClaudeBinaryPath()  ← [CHANGE: macOS candidate branch]
        │     1. claude-code-vm roots (unchanged)
        │     2. CLAUDE_CODE_PATH env override (unchanged, both platforms)
        │     3. if REAL_PLATFORM === 'darwin': macOS candidates
        │         /opt/homebrew/bin/claude  (Apple Silicon)
        │         /usr/local/bin/claude     (Intel)
        │         ~/.local/bin/claude
        │         ~/.local/share/mise/shims/claude
        │         ~/.asdf/shims/claude
        │        else: linuxCandidates (unchanged)
        │     4. Fallback: 'claude' (PATH lookup)
        └── spawn() → child_process.spawn(resolveClaudeBinaryPath(), args, env)

ipc-handler-setup.js
  └── require('@ant/claude-native') → stubs/@ant/claude-native/index.js
        │  process.platform === 'darwin' at this point (spoofed)
        ├── const REAL_PLATFORM = global.__coworkRealPlatform || process.platform
        └── AuthRequest.start()  ← [CHANGE: platform branch]
              if REAL_PLATFORM === 'darwin': execFile('open', [url])
              else:                          execFile('xdg-open', [url])
```

### Recommended Project Structure

No structural changes — all modifications are within existing files.

```
stubs/
├── @ant/
│   ├── claude-swift/js/index.js   MODIFY: resolveClaudeBinaryPath() macOS branch
│   └── claude-native/index.js     MODIFY: AuthRequest.start() platform branch
└── frame-fix/
    └── frame-fix-wrapper.js       MODIFY: NO_MITM_PROXY const + comment; global.__coworkRealPlatform
```

### Pattern 1: Platform-Branched Binary Candidates

**What:** Add a macOS-specific candidates array to `resolveClaudeBinaryPath()` branched on `REAL_PLATFORM`.
**When to use:** Whenever platform-specific executable paths need to be probed.

```javascript
// Source: stubs/@ant/claude-swift/js/index.js:175 (existing pattern extended)
// REAL_PLATFORM is read via withRealPlatform() or global.__coworkRealPlatform
const REAL_PLATFORM = global.__coworkRealPlatform || 'linux';  // safe at module load

function resolveClaudeBinaryPath() {
  // 1. claude-code-vm roots (unchanged)
  // ...

  // 2. CLAUDE_CODE_PATH env override (both platforms — D-03)
  if (process.env.CLAUDE_CODE_PATH) {
    const envPath = process.env.CLAUDE_CODE_PATH;
    if (fs.existsSync(envPath)) {
      trace('Resolved Claude binary (CLAUDE_CODE_PATH): ' + envPath);
      return envPath;
    }
  }

  const home = os.homedir();

  // 3. Platform-specific candidates (D-01)
  if (REAL_PLATFORM === 'darwin') {
    const macCandidates = [
      '/opt/homebrew/bin/claude',         // Apple Silicon Homebrew (primary)
      '/usr/local/bin/claude',             // Intel Homebrew
      path.join(home, '.local/bin/claude'),
      path.join(home, '.local/share/mise/shims/claude'),
      path.join(home, '.asdf/shims/claude'),
    ];
    for (const candidate of macCandidates) {
      try {
        if (fs.existsSync(candidate)) {
          trace('Resolved Claude binary (macOS): ' + candidate);
          return candidate;
        }
      } catch (_) { /* skip */ }
    }
  } else {
    const linuxCandidates = [ /* existing list unchanged */ ];
    for (const candidate of linuxCandidates) {
      try {
        if (fs.existsSync(candidate)) {
          trace('Resolved Claude binary (Linux): ' + candidate);
          return candidate;
        }
      } catch (_) { /* skip */ }
    }
  }

  // 4. PATH fallback (D-02)
  trace('No Claude binary found at known paths, falling back to PATH lookup');
  return 'claude';
}
```

### Pattern 2: Safe REAL_PLATFORM Access in Late-Loaded Stubs

**What:** Stubs loaded after `frame-fix-wrapper.js` spoofs `process.platform` must read the real platform from `global.__coworkRealPlatform`, set by the wrapper before the spoof getter is installed.
**When to use:** Any stub that needs platform-conditional behavior and is `require()`d after `frame-fix-wrapper.js`.

```javascript
// In frame-fix-wrapper.js, immediately after line 532:
const REAL_PLATFORM = process.platform;   // existing line 532
global.__coworkRealPlatform = REAL_PLATFORM;  // NEW: expose before spoof

// In stubs/@ant/claude-native/index.js, at module scope:
// Safe: reads before or after spoof — global is set before spoof getter installed
const REAL_PLATFORM = global.__coworkRealPlatform || process.platform;
```

### Pattern 3: Platform-Branched URL Opener

**What:** Branch `execFile` command on `REAL_PLATFORM` in `AuthRequest.start()`.
**When to use:** Any OS-level command that differs between macOS and Linux.

```javascript
// Source: stubs/@ant/claude-native/index.js:133 (existing code to be extended)
const { execFile } = require('child_process');
const opener = REAL_PLATFORM === 'darwin' ? 'open' : 'xdg-open';
execFile(opener, [url], (err) => {
  if (err) console.error('[claude-native] Failed to open browser:', err.message);
});
```

### Pattern 4: NO_MITM_PROXY Semantic Constant

**What:** Replace the Linux-specific comment in `patchBridgeForwardEvent()` with a semantic constant that makes intent clear on both platforms.
**When to use:** Code that works identically on both platforms but has a platform-specific reason.

```javascript
// In frame-fix-wrapper.js, after REAL_PLATFORM capture (D-06):
const NO_MITM_PROXY = true;  // neither macOS (direct) nor Linux has a VM MITM proxy

// Updated comment block (D-06):
// The asar's sessions-bridge class has a forwardEvent method that drops
// "result" and "stream_event" types. When NO_MITM_PROXY is true (i.e., no VM
// proxy in path), we patch forwardEvent to stop dropping them — the bridge
// transport (already connected) will POST them to CCR directly.
// On macOS the original VM's MITM proxy would have forwarded those to CCR,
// but our stub bypasses the VM entirely.
```

### Anti-Patterns to Avoid

- **Reading `process.platform` in late-loaded stubs for platform branching:** At load time of `claude-native` and `claude-swift`, `process.platform` is already spoofed to `'darwin'`. The branch will always take the darwin path on Linux too. Use `global.__coworkRealPlatform` instead.
- **Using `process.env.REAL_PLATFORM`:** This env var is not currently set in the codebase. `global.__coworkRealPlatform` is the correct mechanism.
- **Platform-gating the `patchBridgeForwardEvent()` IIFE:** Both macOS and Linux need the patch (neither has a MITM proxy). A gate would break macOS responses (D-07).
- **Injecting `ANTHROPIC_AUTH_TOKEN`:** Auth invariant from CLAUDE.md — never inject this. `CLAUDE_CODE_OAUTH_TOKEN` passes through `env_filter.js` untouched.
- **Using `shell.openExternal()` in `claude-native`:** Adds Electron import to a pure Node.js file (D-05).
- **Hard-failing if no candidate is found:** Return `'claude'` (PATH fallback) so the error surfaces as ENOENT in trace log with a useful message (D-02).

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| URL opening on macOS | Custom `open` invocation via exec string | `execFile('open', [url])` | Argument array prevents command injection; `open` is the macOS standard |
| Platform detection | Custom heuristics (checking `/opt/homebrew/bin`, uname, etc.) | `global.__coworkRealPlatform` from frame-fix-wrapper | Single source of truth; already captured before spoofing |

---

## Runtime State Inventory

> Not applicable — this is a code modification phase, not a rename/refactor/migration phase.

---

## Common Pitfalls

### Pitfall 1: `process.platform` Is Spoofed in Late-Loaded Stubs

**What goes wrong:** `claude-native/index.js` and `claude-swift/js/index.js` are `require()`d from `ipc-handler-setup.js`, which runs after `frame-fix-wrapper.js` has installed the `process.platform` spoof getter (line 748). Reading `process.platform` at module scope in those stubs always returns `'darwin'`, making the Linux branch unreachable.

**Why it happens:** The spoof is a `configurable: true` getter on `process.platform` (frame-fix-wrapper line 748). Once installed, all `require()`d modules see the spoofed value unless they use `withRealPlatform()` or the global.

**How to avoid:** Use `global.__coworkRealPlatform` (set in frame-fix-wrapper before line 748) as the authoritative platform value in late-loaded stubs. Fall back to `process.platform` only in code that runs during early bootstrap (before frame-fix-wrapper) or inside `withRealPlatform()` calls.

**Warning signs:** Linux behavior changes (e.g., `xdg-open` branch never taken, binary candidates always use macOS list) after introducing a `process.platform` check in a stub.

### Pitfall 2: Dock-Launched Electron Does Not Inherit Shell PATH

**What goes wrong:** On macOS, clicking the Dock icon launches Electron without inheriting the shell's `PATH`. Homebrew binaries at `/opt/homebrew/bin/` or `/usr/local/bin/` are invisible if PATH lookup (`return 'claude'`) is the only mechanism.

**Why it happens:** macOS app bundles launched via Dock/Spotlight use `launchd` which does not source `.zshrc`, `.bash_profile`, or shell config files.

**How to avoid:** The macOS candidate list in `resolveClaudeBinaryPath()` hard-codes the Homebrew and version-manager paths so they are found independently of PATH. This is the entire reason D-01 exists.

**Warning signs:** `ENOENT: command not found: claude` in the trace log, or spawn failing with `ENOENT` while `which claude` works fine in terminal.

### Pitfall 3: Apple Silicon vs Intel Homebrew Prefix

**What goes wrong:** Apple Silicon Macs install Homebrew at `/opt/homebrew/`; Intel Macs use `/usr/local/`. Checking only one prefix misses the other architecture.

**Why it happens:** Homebrew changed its default prefix with Apple Silicon to avoid conflicts with existing `/usr/local/` Intel installations.

**How to avoid:** Candidate list probes `/opt/homebrew/bin/claude` first (covers the majority of modern Macs), then `/usr/local/bin/claude`. Both are probed via `existsSync` — no architecture detection needed.

**Warning signs:** Cowork works on one developer's Mac but not another's.

### Pitfall 4: `global.__coworkRealPlatform` Must Be Set Before the Spoof

**What goes wrong:** If `global.__coworkRealPlatform = REAL_PLATFORM` is placed after line 748 (where the spoof getter is installed), `REAL_PLATFORM` still holds the correct value but the assignment itself doesn't matter — the getter at line 748 reads from the closed-over `REAL_PLATFORM` const, not from the global. However, placing the global assignment after the spoof creates a confusing ordering and future maintainers may move it incorrectly.

**Why it happens:** Order of operations in module-level code.

**How to avoid:** Place `global.__coworkRealPlatform = REAL_PLATFORM;` immediately after `const REAL_PLATFORM = process.platform;` at line 532 — well before the spoof getter at line 748.

**Warning signs:** N/A for correctness (the value is correct either way) but a code-review finding if it's placed after the spoof.

### Pitfall 5: `patchBridgeForwardEvent()` Must Remain Unconditional

**What goes wrong:** Wrapping the IIFE in `if (NO_MITM_PROXY)` or `if (REAL_PLATFORM === 'linux')` is dead code (since `NO_MITM_PROXY` is always `true` and the patch is needed on macOS too). The real risk is if a future developer adds a `false` branch, believing macOS should skip the patch, causing responses to be silently dropped on macOS.

**Why it happens:** The original comment says "On Linux there's no proxy" — implying macOS does have a proxy and might not need the patch. The `NO_MITM_PROXY` refactor makes it clear that neither platform has a proxy in this codebase.

**How to avoid:** Keep the IIFE unconditional (D-07). The `NO_MITM_PROXY = true` constant is documentation only.

**Warning signs:** No `[bridge-patch] forwardEvent patched` log line on macOS after any refactor.

---

## Code Examples

Verified patterns from codebase inspection:

### `REAL_PLATFORM` Capture in frame-fix-wrapper (existing)

```javascript
// Source: stubs/frame-fix/frame-fix-wrapper.js:532 [VERIFIED: codebase grep]
const REAL_PLATFORM = process.platform;
const REAL_ARCH = process.arch;
const DIRS = createDirs();
```

### Spoof Getter (existing — reference for ordering)

```javascript
// Source: stubs/frame-fix/frame-fix-wrapper.js:748 [VERIFIED: codebase grep]
Object.defineProperty(process, 'platform', {
  get() { return _inOurCode ? REAL_PLATFORM : 'darwin'; },
  configurable: true
});
```

### Injectable Platform Pattern (existing — `dirs.js`)

```javascript
// Source: stubs/cowork/dirs.js:97 [VERIFIED: codebase grep]
// NEVER read os.platform()/live process.platform inside a stub loaded after
// frame-fix-wrapper, which spoofs both to 'darwin'. createDirs() runs at the
// very top of bootstrap (frame-fix-wrapper:530) before the spoof getter is
// installed, so process.platform is the real value here.
const platform = (options && options.platform) || process.platform;
```

### Existing `linuxCandidates` Structure (existing — to be extended)

```javascript
// Source: stubs/@ant/claude-swift/js/index.js:207 [VERIFIED: codebase grep]
const home = os.homedir();
const linuxCandidates = [
  path.join(home, '.local/bin/claude'),
  path.join(home, '.npm-global/bin/claude'),
  '/usr/local/bin/claude',
  '/usr/bin/claude',
  '/home/linuxbrew/.linuxbrew/bin/claude',
  path.join(home, '.linuxbrew/bin/claude'),
  path.join(home, '.local/share/mise/shims/claude'),
  path.join(home, '.asdf/shims/claude'),
];
```

### Existing `AuthRequest.start()` (existing — to be modified)

```javascript
// Source: stubs/@ant/claude-native/index.js:133 [VERIFIED: codebase grep]
const { execFile } = require('child_process');
execFile('xdg-open', [url], (err) => {
  if (err) console.error('[claude-native] Failed to open browser:', err.message);
});
```

### Existing `patchBridgeForwardEvent()` comment block (existing — to be updated)

```javascript
// Source: stubs/frame-fix/frame-fix-wrapper.js:146 [VERIFIED: codebase grep]
// The asar's sessions-bridge class has a forwardEvent method that drops
// "result" and "stream_event" types. On macOS the VM's MITM proxy
// forwards those to CCR instead. On Linux there's no proxy, so we patch
// forwardEvent to stop dropping them — the bridge transport (already
// connected) will POST them to CCR directly.
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Linux-specific comment in `patchBridgeForwardEvent()` | `NO_MITM_PROXY = true` semantic constant | Phase 2 | Makes macOS intent clear; no behavioral change |
| `xdg-open` unconditional | Platform-branched `open` (darwin) / `xdg-open` (linux) | Phase 2 | Auth URL opening works on macOS |
| No macOS binary candidates | macOS candidate array before PATH fallback | Phase 2 | CLI found on Dock-launched macOS |

**Deprecated/outdated:**
- Linux-specific `forwardEvent` comment: replaced by platform-neutral `NO_MITM_PROXY` documentation.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `patchBridgeForwardEvent()` IIFE patches the macOS asar's `sessions-bridge` instance successfully (D-08) | Architecture Patterns | If macOS asar uses a different bridge structure, `patched` stays `false`, responses are silently dropped — diagnosable from missing `[bridge-patch] forwardEvent patched` log line |
| A2 | macOS asar at the installed version subscribes to `'remote_session_start'` on its bridge instance | Common Pitfalls | Same risk as A1; patch detection relies on this subscription being the invariant |

**Note:** A1 and A2 are verified by the Phase 2 live empirical gate (D-10). If the gate passes (visible response in UI), both assumptions are confirmed.

---

## Open Questions

1. **`global.__coworkRealPlatform` vs `withRealPlatform()` pattern for `claude-swift`**
   - What we know: `claude-swift/js/index.js` needs `REAL_PLATFORM` for the binary candidate branch; `withRealPlatform()` is defined in `frame-fix-wrapper.js` and not exported.
   - What's unclear: Whether `resolveClaudeBinaryPath()` should use a module-top global read or an injectable `options.platform` pattern (as in `dirs.js`).
   - Recommendation: Use `global.__coworkRealPlatform || 'linux'` at module scope (same as `claude-native`). The value is stable after `frame-fix-wrapper` runs. The injectable option pattern (used in `dirs.js`) requires callers to pass the platform — unnecessary complexity here since `resolveClaudeBinaryPath()` has no test-injection call sites that need the macOS branch today.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| `/opt/homebrew/bin/claude` | PROC-01 Apple Silicon | Unknown (runtime) | — | `/usr/local/bin/claude` or PATH |
| `/usr/local/bin/claude` | PROC-01 Intel | Unknown (runtime) | — | PATH lookup |
| `open` (macOS built-in) | PLAT-03 | Present on all macOS | macOS built-in | None needed |
| Node.js `child_process` | PLAT-03 | Built-in | Built-in | — |

**Missing dependencies with no fallback:** None — all dependencies are macOS built-ins or the existing Node.js runtime.

**Note:** CLI binary availability is checked at runtime by `resolveClaudeBinaryPath()`. Absence results in a `ENOENT` spawn error surfaced in trace log, which is the expected degradation path (D-02).

---

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | No — auth token unchanged | `CLAUDE_CODE_OAUTH_TOKEN` passthrough via `env_filter.js` |
| V3 Session Management | No — no session changes | Unchanged from Phase 1 |
| V4 Access Control | No — no new access paths | — |
| V5 Input Validation | Yes — `url` in AuthRequest.start() | `ALLOWED_AUTH_ORIGINS` allowlist already checks URL origin before `execFile` |
| V6 Cryptography | No | — |

### Known Threat Patterns for This Stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Command injection via URL in `execFile` | Tampering | Argument array `execFile('open', [url])` — URL passed as array element, not shell-interpolated; `ALLOWED_AUTH_ORIGINS` validates origin before reaching `execFile` |
| PATH hijack on macOS (untrusted `claude` on PATH) | Elevation of Privilege | Hard-coded candidate list checked before PATH fallback; `CLAUDE_CODE_PATH` override for non-standard installs |
| Auth token logging | Information Disclosure | Existing `redactCredentials()` / `redactForLogs()` wrappers; no new logging of auth values |

**Auth invariant (from CLAUDE.md):** `CLAUDE_CODE_OAUTH_TOKEN` is passed through `env_filter.js` untouched. No changes to auth flow in this phase. `ANTHROPIC_AUTH_TOKEN` is never injected.

---

## Sources

### Primary (HIGH confidence)

- `stubs/@ant/claude-swift/js/index.js:175-231` — `resolveClaudeBinaryPath()` full implementation, verified by direct codebase read
- `stubs/@ant/claude-native/index.js:133-136` — `AuthRequest.start()` current `xdg-open` call, verified by direct codebase read
- `stubs/frame-fix/frame-fix-wrapper.js:532,748,156-224` — `REAL_PLATFORM` capture, spoof getter, `patchBridgeForwardEvent()` IIFE, verified by direct codebase read
- `stubs/cowork/dirs.js:91-97` — injectable platform pattern documentation, verified by direct codebase read
- `.planning/phases/02-first-message/02-CONTEXT.md` — all locked decisions D-01 through D-10

### Secondary (MEDIUM confidence)

- macOS Homebrew prefix convention (`/opt/homebrew` vs `/usr/local`) — industry knowledge, cross-referenced with CONTEXT.md D-01 ordering

### Tertiary (LOW confidence)

None — all claims are grounded in codebase inspection or locked decisions.

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — no new packages; built-ins only
- Architecture: HIGH — complete codebase read of all three files to be modified
- Pitfalls: HIGH — derived from frame-fix-wrapper ordering analysis (lines 532, 748)
- Live gate: HIGH — pattern matches Phase 1 empirical gate discipline

**Research date:** 2026-06-24
**Valid until:** 2026-08-24 (stable — tied to Claude Desktop asar structure, unlikely to change without a major update)
