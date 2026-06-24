# Phase 1: Install & Foundation - Research

**Researched:** 2026-06-24
**Domain:** macOS Electron bundle patching (fuse-flip + asar repack + ad-hoc re-sign), cross-platform JS-stub path/runtime branching
**Confidence:** HIGH (builds on prior research verified against live Claude Desktop v1.569.0 / macOS 26.4; two behavioral unknowns remain MEDIUM/LOW and are gated by the empirical step)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Patched bundle lives at `~/Applications/Claude.app`. `install-macos.sh` copies official `/Applications/Claude.app` to `~/Applications/`, patches the copy, re-signs it there. Official `/Applications/Claude.app` left untouched.
- **D-02:** Launch via normal macOS affordances (Spotlight / Dock / `open -a`) like any installed app — not script-only. `launch-macos.sh` exists primarily for the dev/test loop and the auto-update warning check (D-08).
- **D-03:** Rationale: `~/Applications` is user-writable, so the App Management TCC gate (Pitfall 1) never fires — no permission grant required. Keeps official copy as clean fallback.
- **D-04:** New, SEPARATE `install-macos.sh` and `launch-macos.sh`. Existing Linux `install.sh` / `launch.sh` left UNTOUCHED.
- **D-05:** Rationale: the macOS bundle workflow (fuse-flip, copy-to-`~/Applications`, asar repack, `Info.plist` hash update, `codesign --force --deep --sign -`, `xattr -dr com.apple.quarantine`) is fundamentally different from the Linux electron+asar-cache approach. No shared-helper refactor of `install.sh` this phase.
- **D-06:** Phase 1 begins with an upfront validation gate before the full install workflow is built. Order so the two binary blockers are confirmed first:
  1. Flip the two fuses (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`) on a copied bundle, repack a (possibly no-op) asar, update the `Info.plist` hash, ad-hoc re-sign, and confirm the bundle launches under its hardened runtime.
  2. Read `LocalAgentModeSessionManager` in the extracted macOS asar to confirm whether `CLAUDE_CODE_OAUTH_TOKEN` is present in `vm.spawn()` env vars (Phase 2 gate, cheap to read now).
- **D-07:** Only after both checks pass is the full `install-macos.sh` design locked. If launch check fails, fall back to a separately-installed `electron` binary. If token absent, flag loudly for Phase 2 auth design (do not build session features assuming it's present).
- **D-08:** Auto-update resilience v1 = detect-and-warn on launch. `launch-macos.sh` cheaply checks the patched `~/Applications/Claude.app` still has our stubs present and a valid ad-hoc signature; if not, prints a clear "patches missing — re-run `install-macos.sh`" warning, then launches.
- **D-09:** Full automatic re-patch detection (UPDATE-01) deferred to v2. Do NOT disable the Squirrel updater this phase. Since we patch the `~/Applications` copy and leave `/Applications` untouched, Squirrel updates the official copy and leaves ours stale — the warning surfaces version drift.

### Claude's Discretion

- Platform detection mechanism inside the stubs (`REAL_PLATFORM` semantic flag vs `process.platform`) — note `frame-fix-wrapper.js` spoofs `process.platform` to `darwin`, so `REAL_PLATFORM` is the correct semantic for "am I actually on macOS".
- Exact `dirs.js` branch shape and which cowork-specific dirs stay XDG vs move under `~/Library/Application Support` — follow research ARCHITECTURE.md guidance.
- Session directory name constant (`local-agent-mode-sessions` vs `claude-code-sessions`, PATH-03) — MUST be empirically verified by inspecting the macOS asar's session manager before writing the `dirs.js` constant. Pattern is identical regardless; only the constant changes.
- Whether the `enable-cowork.py` patch is a no-op on the macOS build — run it in dry-run against the extracted macOS `index.js` and confirm before committing the patch step (Pitfall 15).

### Deferred Ideas (OUT OF SCOPE)

- **UPDATE-01 (v2):** Automatic detection + re-application of patches after Squirrel overwrites the bundle. v1 only warns.
- **Disabling the Squirrel auto-updater:** considered, rejected for v1 as too invasive.
- **Shared install-script helper library** (`lib/patch-common.sh`): deferred — would require refactoring the working Linux `install.sh`.
- **macOS native features** (MACOS-01 login items, MACOS-02 dock badge, MACOS-03 `--no-sandbox` removal): v2.
- **PLAT-02 / PLAT-03 / PROC-01..03 / FEAT-01..04:** Later phases (2 and 3). Out of scope for Phase 1.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| INST-01 | `install-macos.sh` disables `EnableEmbeddedAsarIntegrityValidation` + `OnlyLoadAppFromAsar` fuses in the Framework binary | Fuse-flip via `@electron/fuses` `flipFuses()`; both fuses verified ENABLED on live bundle (STACK.md). See "Empirical-Unknowns Gate" + "Install Sequence" below. |
| INST-02 | `install-macos.sh` repacks `app.asar` with macOS-specific patches (entry-point redirect + stub replacement only; titlebar + resource-path patches skipped) | Only 2 of 4 patch categories apply on macOS — titlebar and resource-path verified absent from macOS `index.pre.js` (STACK.md "Patches NOT Needed"). See "Patch Matrix". |
| INST-03 | `install-macos.sh` updates `ElectronAsarIntegrity` hash in `Info.plist` after asar repack | SHA256 of repacked asar → `plutil`/`PlistBuddy` write to `Info.plist`. Required because fuse 4 was historically ON; see "Hash Update". |
| INST-04 | `install-macos.sh` ad-hoc re-signs `Claude.app` via `codesign --force --deep --sign -` | Must preserve bundle identifier (Pitfall 12). See "Re-sign". |
| INST-05 | `install-macos.sh` removes `com.apple.quarantine` xattr after signing | `xattr -dr com.apple.quarantine` (Pitfall 2). See "De-quarantine". |
| INST-06 | `launch-macos.sh` launches without `--password-store`, Wayland, or Ozone flags | macOS uses Keychain natively; Linux flags must be absent (Pitfall 14). See "launch-macos.sh". |
| PATH-01 | `dirs.js` returns `~/Library/Application Support/Claude` as config root when `process.platform === 'darwin'` | `createDirs()` darwin branch (ARCHITECTURE.md §1, Pitfall 8). See "dirs.js change". |
| PATH-02 | `asar_adapter.js` disables `DEFAULT_FILESYSTEM_PATH_ALIASES` when `REAL_PLATFORM === 'darwin'` | Alias maps real macOS path → non-existent XDG path; inverts on macOS (Pitfall 11). See "asar_adapter.js change". |
| PATH-03 | Correct macOS session directory name empirically verified and used in `dirs.js` | `local-agent-mode-sessions` vs `claude-code-sessions`/`LocalAgentModeSessions` — MUST inspect macOS asar. See "Empirical: session dir name". |
| PLAT-01 | `frame-fix-wrapper.js` guards TMPDIR fix, disclaimer binary creation, graceful-quit-on-close, and global-shortcut default behind `REAL_PLATFORM === 'linux'` | 4 guards; `window-close` at line 1226 already gated, but the `window-all-closed` handler at line 917 and the TMPDIR/disclaimer/shortcut block at lines 528-615 are NOT yet gated. See "frame-fix-wrapper.js change". |
| PLAT-04 | `sessions_api.js` `/proc/self/fd` usage guarded behind Linux platform check to avoid ENOENT crashes on macOS | `readAuthTokenFromFileDescriptor()` reads `/proc/self/fd/<N>` (line 163) — does not exist on macOS. See "sessions_api.js change". |
</phase_requirements>

## Summary

Phase 1 turns the verified project-level research into a launchable, patched `Claude.app` on macOS. It has two distinct workstreams that the plan must order correctly:

1. **A bundle-patching pipeline** (`install-macos.sh` + `launch-macos.sh`) that disables two Electron security fuses, repacks the asar with exactly two patch categories, updates the `Info.plist` integrity hash, ad-hoc re-signs, and strips quarantine — all against a *copy* in `~/Applications/Claude.app` so the App Management TCC gate never fires.
2. **Five additive stub-file edits** (`dirs.js`, `asar_adapter.js`, `frame-fix-wrapper.js`, `sessions_api.js`, plus the new launch script) that each add a `REAL_PLATFORM === 'darwin'`/`'linux'` branch while keeping the Linux code path byte-identical so the 215+ test suite stays green.

The decisive structural rule is **validation-first ordering (D-06)**: before any of the full pipeline or stub work is locked, an upfront empirical gate must prove (a) a fuse-flipped, re-signed, possibly-no-op-repacked bundle actually *launches* under hardened runtime, and (b) whether the macOS asar passes `CLAUDE_CODE_OAUTH_TOKEN` in `vm.spawn()` env vars. Both are cheap to check now and either one failing changes the strategy (fallback to separately-installed `electron`; or flag auth for Phase 2). The session directory name (PATH-03) and the `enable-cowork.py` no-op question are two further empirical reads folded into the same gate because they are cheap and block `dirs.js`/the patch step respectively.

**Primary recommendation:** Plan the empirical-unknowns gate as the first wave (a single thin throwaway script + three asar reads). Lock `dirs.js` second (everything derives from it). Then build `install-macos.sh` and the four stub edits in parallel, running `node --test tests/node/current-path/*.test.cjs` after each stub edit. `launch-macos.sh` (with the D-08 warning check) comes last because it exercises the whole pipeline. Use `REAL_PLATFORM = process.platform` captured before spoofing as the single platform idiom — do not introduce parallel platform files.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Disable Electron fuses | Install pipeline (`install-macos.sh` + `@electron/fuses`) | — | Fuse wire lives in the Framework Mach-O binary; only flippable at install time, before any JS runs |
| Asar repack + 2 patches | Install pipeline (`install-macos.sh` + `@electron/asar`) | `enable-cowork.py` (AST patch) | asar is the unit Electron loads; patches are applied to the extracted tree then repacked |
| Integrity hash + re-sign + de-quarantine | Install pipeline (macOS built-ins `plutil`/`codesign`/`xattr`) | — | Bundle-level sealing; must re-run after every repack |
| Config/session path roots | Stub runtime (`dirs.js` `createDirs()`) | `asar_adapter.js`, `/sessions` symlink | All modules derive paths from `createDirs()`; single source of truth |
| Path-alias suppression | Stub runtime (`asar_adapter.js`) | `dirs.js` | Alias only needed when stub-XDG and asar-macOS paths disagree (Linux only) |
| Launch-time platform behavior guards | Stub runtime (`frame-fix-wrapper.js`) | — | TMPDIR/disclaimer/shortcut/quit are Linux-compensation hacks; must not fire on real macOS |
| FD-based auth token read | Stub runtime (`sessions_api.js`) | — | `/proc/self/fd` is a Linux procfs path; macOS must fall through to `_authToken` |
| Launch invocation (no Linux flags) + patch-drift warning | Launch script (`launch-macos.sh`) | `codesign --verify`, stub-presence check | macOS Keychain/Cocoa needs none of the Wayland/password-store flags |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@electron/fuses` | **2.1.2** (latest) — NOT `^1.8.0` | Read/flip `EnableEmbeddedAsarIntegrityValidation` + `OnlyLoadAppFromAsar` in the Framework binary | Official Electron tool; only way to toggle the fuse wire `[VERIFIED: npm registry — npm view @electron/fuses version → 2.1.2, published 2026-06-05]` |
| `@electron/asar` | ^3.2.0 (already a devDependency, line 7 of package.json) | Extract / repack `app.asar` | Already used by the Linux path `[VERIFIED: codebase grep package.json]` |
| `codesign` | system (`/usr/bin/codesign`) | Ad-hoc re-sign bundle after repack | macOS built-in; ad-hoc (`-`) needs no Apple Developer account `[CITED: research/STACK.md, PITFALLS.md Pitfall 2]` |
| `plutil` / `PlistBuddy` | system | Update `ElectronAsarIntegrity` hash in `Info.plist` | macOS built-ins for plist editing `[CITED: research/STACK.md]` |
| `xattr` | system | Strip `com.apple.quarantine` | macOS built-in `[CITED: research/PITFALLS.md Pitfall 2]` |
| `enable-cowork.py` | existing (140 lines) | Cowork feature-gate AST patch | Platform-neutral; reuse as-is, dry-run verify first `[VERIFIED: codebase grep]` |
| Node.js | >= 22 | Run install script + fuse-flip | Existing project requirement `[CITED: research/STACK.md]` |

> **VERSION DISCREPANCY — planner must resolve:** Prior research (STACK.md) specifies `@electron/fuses ^1.8.0`. The current latest is **2.1.2** (`npm view`, published 2026-06-05). The `flipFuses()` API and `FuseV1Options` enum are stable across 1.x→2.x, but **2.x raised its minimum Node to >=22** and may change peer expectations. Recommend pinning `@electron/fuses` `^2.1.2` (matches project Node >=22) and re-confirming `FuseVersion.V1` + `FuseV1Options.EnableEmbeddedAsarIntegrityValidation` / `.OnlyLoadAppFromAsar` exist in 2.1.2 during the empirical gate. Do NOT silently adopt `^1.8.0` from the stale doc.

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `shasum -a 256` / Node `crypto` | system / built-in | Compute SHA256 of repacked asar for `Info.plist` | After every `asar pack` |
| `ditto` / `cp -R` | system | Copy `/Applications/Claude.app` → `~/Applications/` preserving bundle structure + xattrs | Copy step (use `ditto` to preserve extended attributes/symlinks correctly) |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `flipFuses()` programmatic | `npx @electron/fuses write --app ...` CLI | CLI is fine for a one-shot but harder to script idempotently / read current state; programmatic gives clean go/no-go. Either acceptable. |
| `plutil -replace` | `/usr/libexec/PlistBuddy -c "Set ..."` | PlistBuddy handles nested dict keys with `/` in the key name (`Resources/app.asar`) more predictably; `plutil` needs careful keypath quoting. Recommend PlistBuddy for the nested `ElectronAsarIntegrity:Resources/app.asar:hash` write. |
| Bundled Electron in Claude.app | Separately-installed `electron` npm binary | The bundled binary is the right Electron version and the D-07 *primary* path; the separate binary is the documented *fallback* only if the launch gate fails. |

**Installation:**
```bash
npm install --save-dev @electron/fuses@^2.1.2
# @electron/asar already present; codesign/plutil/PlistBuddy/xattr/ditto are macOS built-ins
```

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `@electron/fuses` | npm | mature (latest 2.1.2, 2026-06-05) | high (official Electron org) | github.com/electron/fuses | OK | Approved — pin `^2.1.2` |
| `@electron/asar` | npm | mature | high (official Electron org) | github.com/electron/asar | OK | Approved — already a devDependency |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

> `@electron/fuses` was verified via the npm registry (`npm view @electron/fuses version`) AND is part of the official `@electron` scope referenced by Electron's own ASAR-integrity documentation (already cited in prior research). Both packages are first-party Electron tooling.

## Architecture Patterns

### System Architecture Diagram

```
                          install-macos.sh  (run once / after each Claude update)
                                   │
   /Applications/Claude.app ──ditto copy──▶ ~/Applications/Claude.app   (D-01: official untouched)
                                                     │
        ┌────────────────────────────────────────────┼───────────────────────────────┐
        ▼                                             ▼                               ▼
 (1) @electron/fuses flipFuses()        (2) asar extract → patch → repack      (3) seal bundle
   Framework binary:                      macos-app-extracted/                   a. SHA256(app.asar)
     EnableEmbeddedAsarIntegrity OFF        • package.json main →                   → Info.plist
     OnlyLoadAppFromAsar         OFF          frame-fix-entry.js                     ElectronAsarIntegrity
                                            • @ant/claude-swift/js/index.js →     b. codesign --force
                                              our JS stub                            --deep --sign -
                                            • enable-cowork.py (dry-run first)       (preserve identifier)
                                            • NO titlebar / NO resource-path        c. xattr -dr
                                            asar pack → Contents/Resources/app.asar    com.apple.quarantine
        └────────────────────────────────────────────┴───────────────────────────────┘
                                                     │
                          launch-macos.sh ──┐        ▼  (D-02: also Spotlight/Dock/open -a)
                          warns if stubs     └▶  open -a ~/Applications/Claude.app
                          missing / sig bad         (no --password-store / Wayland / Ozone flags)
                                                     │
                                              Electron loads patched app.asar
                                                     │
                          frame-fix-entry.js ──▶ frame-fix-wrapper.js (REAL_PLATFORM captured)
                                                     │
            ┌────────────────────────────────────────┼─────────────────────────────────┐
            ▼                          ▼              ▼                ▼                  ▼
       dirs.js                asar_adapter.js   frame-fix guards  sessions_api.js   @ant/claude-swift
   darwin → ~/Library/        aliases OFF       TMPDIR/disclaimer  /proc/self/fd     js/index.js stub
   Application Support/Claude  on darwin         /shortcut/quit     guarded on darwin  (vm.spawn — Phase 2)
   (PATH-01/03)               (PATH-02)          → linux only (PLAT-01)  (PLAT-04)
```

Data-flow note: A reader can trace a launch from `install-macos.sh` producing a sealed bundle, through `open -a` invoking Electron, through `frame-fix-entry.js` → wrapper → the five platform-branched stub seams. The asar `vm.spawn()` round-trip (the actual Cowork message) is intentionally OUT of scope (Phase 2).

### Recommended Project Structure
```
.
├── install-macos.sh         # NEW — fuse-flip, copy, patch, repack, hash, re-sign, de-quarantine
├── launch-macos.sh          # NEW — open -a + D-08 drift warning; no Linux flags
├── enable-cowork.py         # EXISTING — reuse as-is, dry-run verify on macOS index.js
├── install.sh / launch.sh   # EXISTING Linux — DO NOT TOUCH (D-04)
├── macos-app-extracted/     # NEW extract target (separate from linux-app-extracted/)
└── stubs/
    ├── cowork/dirs.js                 # darwin path branch (PATH-01, PATH-03)
    ├── cowork/asar_adapter.js         # alias gate (PATH-02)
    ├── cowork/sessions_api.js         # /proc/self/fd guard (PLAT-04)
    └── frame-fix/frame-fix-wrapper.js # 4 guards (PLAT-01)
```

### Pattern 1: REAL_PLATFORM capture-before-spoof
**What:** Capture `const REAL_PLATFORM = process.platform` at the top of each affected module BEFORE the wrapper installs the `darwin` spoof getter. Branch on `REAL_PLATFORM`, never on `os.platform()` (also spoofed) or the live `process.platform` (spoofed `darwin` after wrapper loads).
**When to use:** Every platform branch in this phase.
**Example:**
```javascript
// Source: stubs/frame-fix/frame-fix-wrapper.js:528 (established idiom)
const REAL_PLATFORM = process.platform; // captured before spoofing
// ... later, the spoof getter returns REAL_PLATFORM only inside our code:
//   get() { return _inOurCode ? REAL_PLATFORM : 'darwin'; }   (line 727)

if (REAL_PLATFORM === 'linux') {
  // Linux-compensation behavior (TMPDIR fix, disclaimer shim, etc.)
} // on darwin: do nothing — the real macOS environment is already correct
```
**`dirs.js` caveat:** `createDirs()` already accepts `options.platform` (line 77-79) and falls back to `process.platform`. Because `createDirs()` is called at wrapper init (line 530) *before* spoofing fully takes hold AND is also called from test harnesses, the cleanest approach is: branch on `options.platform || process.platform`, and in the wrapper pass `{ platform: REAL_PLATFORM }` explicitly. The `dirs.test.cjs` suite already drives `createDirs({ platform, homeDir, env })` — see Pattern 3.

### Pattern 2: Patch-drift warning (D-08)
**What:** `launch-macos.sh` cheaply verifies before launching that (a) our stub marker exists in the bundle's asar tree / repacked asar, and (b) `codesign --verify` still passes. If either fails, print a loud "patches missing — re-run install-macos.sh" warning, then launch anyway.
**When to use:** Every `launch-macos.sh` invocation.
**Example:**
```bash
# Source: derived from D-08; codesign verify pattern from PITFALLS.md Pitfall 2
APP="$HOME/Applications/Claude.app"
if ! codesign --verify --deep --strict "$APP" >/dev/null 2>&1; then
  echo "WARNING: $APP signature invalid — patches may have been overwritten by an update."
  echo "         Re-run ./install-macos.sh to re-apply patches."
fi
# (also grep the repacked asar for our stub marker string)
open -a "$APP"
```

### Pattern 3: Test parity via options injection
**What:** Keep every stub change driven by an injectable platform/home/env so the existing tests can exercise both branches without spawning a real macOS process.
**When to use:** `dirs.js`, and any new helper.
**Example:**
```javascript
// Source: tests/node/current-path/dirs.test.cjs already calls createDirs({...})
const macos = createDirs({ platform: 'darwin', homeDir: '/Users/test' });
assert.equal(macos.claudeConfigRoot, '/Users/test/Library/Application Support/Claude');
const linux = createDirs({ platform: 'linux', homeDir: '/home/test', env: {} });
assert.equal(linux.claudeConfigRoot, '/home/test/.config/Claude'); // unchanged
```

### Anti-Patterns to Avoid
- **Patching `/Applications/Claude.app` in place:** triggers App Management TCC (Pitfall 1); silent EPERM. Always operate on the `~/Applications` copy (D-01).
- **Skipping re-sign or de-quarantine after a repack:** Gatekeeper "damaged" dialog (Pitfall 2). Both steps must run after *every* repack, not once.
- **Changing the bundle identifier during ad-hoc sign:** breaks `safeStorage` Keychain lookup → missing OAuth token (Pitfall 12). Use `codesign --force --deep --sign -` (ad-hoc preserves identifier) and verify `codesign -dv` still shows `Identifier=...Claude`.
- **Branching on `os.platform()` or live `process.platform` inside stubs:** both are spoofed to `darwin`; use the captured `REAL_PLATFORM`.
- **Parallel platform files (`dirs-macos.js`):** rejected by ARCHITECTURE.md — inline branches keep the test suite single-pathed and avoid a dispatch layer.
- **Applying the titlebar or resource-path sed patches on macOS:** macOS `index.pre.js` contains neither string (STACK.md verified); the sed is a harmless no-op at best, but gating it OFF avoids accidental future breakage and keeps INST-02's "only 2 categories" contract explicit.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Toggle Electron fuse wire | Hand-edit the Mach-O binary / sentinel-string search | `@electron/fuses` `flipFuses()` | Fuse wire format + position is version-specific; the official tool reads/writes it safely |
| Repack asar | Custom tar/zip | `@electron/asar` | asar has a specific header/offset format; the official packer matches what Electron expects |
| Update plist integrity hash | sed/regex on binary plist | `PlistBuddy` / `plutil` | `Info.plist` may be a binary plist; text tools corrupt it |
| Re-seal bundle | Manual `_CodeSignature/CodeResources` editing | `codesign --force --deep --sign -` | codesign regenerates the sealed-resources manifest correctly |
| Cowork gate patch | New regex against minified JS | existing `enable-cowork.py` (AST-based) | AST patch survives minifier variable renames; reuse it |

**Key insight:** Every step in this phase has a first-party tool. The only bespoke code is the thin shell glue and the five additive JS branches — keep it that way.

## Runtime State Inventory

> This phase is greenfield-for-macOS (no existing macOS install of *our* port to migrate). It does, however, interact with macOS-registered state. Each category answered explicitly:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | None of *ours* yet on macOS. The official Claude Desktop stores config/sessions at `~/Library/Application Support/Claude/` — our `dirs.js` darwin branch must point there so the asar and our stub agree. No data migration (fresh macOS install of the port). | Code edit only (PATH-01/03) — point `dirs.js` at the real macOS root |
| Live service config | The official `/Applications/Claude.app` is updated by **Squirrel** out-of-band; our patched `~/Applications` copy goes stale silently (D-09). Not in git. | D-08 detect-and-warn in `launch-macos.sh`. Full re-patch (UPDATE-01) deferred to v2. |
| OS-registered state | **macOS Keychain** holds "Claude Safe Storage" keyed by bundle identifier — the OAuth token the asar passes to `vm.spawn()`. Ad-hoc re-sign with a changed identifier orphans it (Pitfall 12). **TCC App Management** governs `/Applications` writes — avoided entirely by working on the `~/Applications` copy (Pitfall 1, D-03). **Gatekeeper/quarantine** xattr is set on the copied bundle. | Preserve bundle identifier on re-sign (INST-04); strip quarantine (INST-05); never write into `/Applications` (D-01) |
| Secrets/env vars | `CLAUDE_CODE_OAUTH_TOKEN` — presence in macOS `vm.spawn()` env vars is UNVERIFIED (Pitfall 6, PROC-02). This is a Phase 2 gate but the empirical read is folded into Phase 1's gate (D-06.2). No env-var rename in this phase. | Read `LocalAgentModeSessionManager` in macOS asar now; flag for Phase 2 if absent (D-07) |
| Build artifacts | `macos-app-extracted/` (new, gitignore-worthy), repacked `app.asar` inside the `~/Applications` copy, and the fuse-flipped Framework binary. All regenerated by `install-macos.sh`. The Linux `linux-app-extracted/` and `.asar-cache/` are untouched (D-04). | Ensure `macos-app-extracted/` is separate from `linux-app-extracted/`; `.gitignore` it |

**Nothing found requiring data migration:** Confirmed — this is a first macOS install of the port, not a rename of existing macOS state.

## Common Pitfalls

(Full catalog in `.planning/research/PITFALLS.md`; below are the Phase-1-relevant ones with phase-scoped framing.)

### Pitfall 1: App Management TCC blocks in-place asar writes
**What goes wrong:** Writing into `/Applications/Claude.app/Contents/` silently fails (EPERM) under macOS Ventura+ App Management TCC.
**Why it happens:** TCC `kTCCServiceSystemPolicyAppBundles` protects `/Applications/*.app`.
**How to avoid:** D-01 — operate only on the `~/Applications/Claude.app` copy (user-writable, not TCC-gated).
**Warning signs:** `codesign -dvvv /Applications/Claude.app` shows an intact Anthropic signature after your patch attempt → the write was blocked.

### Pitfall 2: Gatekeeper blocks the modified bundle
**What goes wrong:** Repacking the asar invalidates the signature; first launch shows "Claude is damaged and can't be opened."
**Why it happens:** The code signature seals `app.asar`; repack breaks the hash.
**How to avoid:** `codesign --force --deep --sign -` then `xattr -dr com.apple.quarantine` after EVERY repack (INST-04/05).
**Warning signs:** `codesign --verify --deep --strict ~/Applications/Claude.app` prints `invalid`.

### Pitfall 3 (folded into the gate): ASAR integrity fuse
**What goes wrong:** With `EnableEmbeddedAsarIntegrityValidation` ON, Electron rejects the repacked asar before JS runs — app crashes at startup, no stack trace.
**Why it happens:** Both fuses are ENABLED on the live macOS bundle (STACK.md verified).
**How to avoid:** INST-01 disables both via `@electron/fuses` *before* the repack matters. The empirical gate proves the flip+repack+re-sign actually launches.
**Warning signs:** Immediate launch crash with no console output even though `codesign --verify` passes.

### Pitfall 5: disclaimer binary overwrites the live bundle
**What goes wrong:** `frame-fix-wrapper.js` lines 609-615 compute `path.dirname(process.resourcesPath)/Helpers/disclaimer` and write a shim there. On macOS `process.resourcesPath` is inside the signed bundle → overwrites the REAL disclaimer binary, invalidating the signature.
**Why it happens:** The block assumes Linux's writable extracted tree.
**How to avoid:** Gate the entire disclaimer block (and its `child_process` intercept) behind `REAL_PLATFORM === 'linux'` (PLAT-01).
**Warning signs:** `[disclaimer] Could not create passthrough` in the log on macOS; broken signature on the next launch.

### Pitfall 8 / 9 / 11: path-root cascade
**What goes wrong:** XDG paths used where macOS expects `~/Library/Application Support/Claude` (Pitfall 8); the `/sessions/` symlink base wrong (9); the `asar_adapter` alias translates the real macOS path to a non-existent XDG path (11).
**How to avoid:** Fix `dirs.js` darwin branch FIRST (PATH-01) — `/sessions` base and `claudeSessionsBase` derive from it. Gate `DEFAULT_FILESYSTEM_PATH_ALIASES` to `[]` on darwin (PATH-02). Note the existing `rewriteAliasedFilePath()` already short-circuits when the input path exists (line 117) — but per Pitfall 11 do NOT rely on that guard alone; explicitly empty the alias list on darwin.
**Warning signs:** "Projects directory not found"; `[Cowork] Rewrote stale FileSystem path:` ever firing on macOS.

### Pitfall 13: window-all-closed fights Dock convention
**What goes wrong:** The `window-all-closed` handler at line 917 calls `gracefulQuit()` unconditionally and fires before the asar's darwin-aware handler → closing the window quits the app, violating macOS convention.
**Why it happens:** Written for Linux where closing the last window should quit.
**How to avoid:** Gate the line-917 handler (and `gracefulQuit` registration) behind `REAL_PLATFORM === 'linux'`. Note: the *other* window-close path at line 1226 is ALREADY correctly gated `REAL_PLATFORM === 'linux'` — line 917 is the one that needs the guard added (PLAT-01).
**Warning signs:** Closing the Claude window fully quits the app on macOS.

### Pitfall 14: Linux launch flags on macOS
**What goes wrong:** `--password-store=gnome-libsecret`, `--ozone-platform-hint`, `--wayland-text-input-version`, `--enable-features=GlobalShortcutsPortal`, `--class=Claude` are Linux-only; `--password-store` in particular can break `safeStorage`.
**How to avoid:** `launch-macos.sh` must omit all of them (INST-06). macOS invocation is just `open -a "$APP"` (or direct Electron-binary invocation for the dev loop).
**Warning signs:** "Unrecognized switch" warnings; `safeStorage.isEncryptionAvailable()` false.

### Pitfall 15: enable-cowork.py regex misses the macOS gate
**What goes wrong:** The minified gate-function pattern in the macOS build may differ from Linux; `enable-cowork.py` exits "No platform gate function found", OR the gate is already a no-op because the real platform is `darwin`.
**How to avoid:** Run `enable-cowork.py` in dry-run against `macos-app-extracted/.vite/build/index.js` during the gate. If it's a confirmed no-op (gate already returns `supported` on darwin), document that and decide whether to keep the step (harmless) or skip it. Do not assume.
**Warning signs:** Cowork tab absent after patching, or the script aborts.

## Code Examples

### Empirical gate: flip the two fuses on a copied bundle
```javascript
// Source: @electron/fuses README (flipFuses) + STACK.md fuse indices
// Run against ~/Applications/Claude.app BEFORE the full pipeline is built.
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
const path = require('path');

const appPath = path.join(process.env.HOME, 'Applications', 'Claude.app',
  'Contents', 'MacOS', 'Claude'); // the Electron binary (Framework target may differ — verify)

(async () => {
  await flipFuses(appPath, {
    version: FuseVersion.V1,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false, // index 4
    [FuseV1Options.OnlyLoadAppFromAsar]: false,                   // index 5
    resetAdHocDarwinSignature: true, // re-applies an ad-hoc sig after the binary edit
  });
})();
```
> Confirm during the gate: (a) whether `flipFuses` should target `Contents/MacOS/Claude` or the `Electron Framework` binary inside `Contents/Frameworks/...` (STACK.md read the fuse wire from `Contents/MacOS/Claude`); (b) that `FuseV1Options` in 2.1.2 still exposes both option names.

### Empirical gate: update the Info.plist integrity hash
```bash
# Source: STACK.md (ElectronAsarIntegrity structure) + Electron asar-integrity docs
APP="$HOME/Applications/Claude.app"
ASAR="$APP/Contents/Resources/app.asar"
HASH=$(shasum -a 256 "$ASAR" | awk '{print $1}')
# Nested key contains a slash, so PlistBuddy is the safe writer:
/usr/libexec/PlistBuddy -c \
  "Set :ElectronAsarIntegrity:Resources/app.asar:hash $HASH" \
  "$APP/Contents/Info.plist"
```

### Empirical gate: re-sign + de-quarantine
```bash
# Source: PITFALLS.md Pitfall 2 + Pitfall 12 (preserve identifier)
codesign --force --deep --sign - "$HOME/Applications/Claude.app"
codesign --verify --deep --strict "$HOME/Applications/Claude.app"   # must print nothing / exit 0
codesign -dv "$HOME/Applications/Claude.app" 2>&1 | grep Identifier  # confirm identifier unchanged
xattr -dr com.apple.quarantine "$HOME/Applications/Claude.app"
open -a "$HOME/Applications/Claude.app"   # PASS = launches; FAIL = "damaged" or silent crash
```

### Empirical reads: session dir name + OAuth token presence
```bash
# Source: D-06.2, PATH-03, PROC-02 — read the extracted macOS asar
asar extract /Applications/Claude.app/Contents/Resources/app.asar macos-app-extracted/

# PATH-03: which session directory name does the asar construct?
grep -rIoE "local-agent-mode-sessions|LocalAgentModeSessions|claude-code-sessions" \
  macos-app-extracted/.vite/build/ | sort -u

# PROC-02: is CLAUDE_CODE_OAUTH_TOKEN passed in vm.spawn() env vars on macOS?
grep -rIn "CLAUDE_CODE_OAUTH_TOKEN" macos-app-extracted/.vite/build/
grep -rIn "LocalAgentModeSessionManager" macos-app-extracted/.vite/build/   # locate the spawn site
```

### dirs.js darwin branch (PATH-01 / PATH-03)
```javascript
// Source: stubs/cowork/dirs.js createDirs() + ARCHITECTURE.md §1 + Pitfall 8
const platform = (options && options.platform) || process.platform;
let claudeConfigRoot;
if (platform === 'darwin') {
  const appSupport = path.join(homeDir, 'Library', 'Application Support');
  claudeConfigRoot = path.join(appSupport, 'Claude');
  // cowork-specific roots: macOS has no XDG — keep them under Application Support/claude-cowork
  // (planner: confirm whether to use ~/Library/Logs for coworkLogsDir per STACK.md table)
} else {
  claudeConfigRoot = path.join(xdgConfigHome, 'Claude'); // UNCHANGED Linux path
}
// claudeLocalAgentRoot uses the empirically-verified PATH-03 constant:
const SESSION_DIR_NAME = /* 'local-agent-mode-sessions' | 'LocalAgentModeSessions' — VERIFY */;
const claudeLocalAgentRoot = path.join(claudeConfigRoot, SESSION_DIR_NAME);
// claudeSessionsBase = path.join(claudeLocalAgentRoot, 'sessions')  → /sessions symlink base derives here
```

### asar_adapter.js alias gate (PATH-02)
```javascript
// Source: stubs/cowork/asar_adapter.js:16 + Pitfall 11
const REAL_PLATFORM = process.platform; // captured at module load, before spoof
const DEFAULT_FILESYSTEM_PATH_ALIASES = REAL_PLATFORM === 'darwin'
  ? []  // on real macOS the asar and stub agree on ~/Library/Application Support paths
  : [ /* existing _legacyLocalAgentRoot → _xdgLocalAgentRoot + project aliases */ ];
```

### sessions_api.js /proc/self/fd guard (PLAT-04)
```javascript
// Source: stubs/cowork/sessions_api.js:151-169 + Pitfall 10
function readAuthTokenFromFileDescriptor(authFileDescriptor, readTextFileSync) {
  if (process.platform !== 'linux') {
    // /proc/self/fd is Linux procfs; on macOS fall through to the _authToken path
    return null;
  }
  // ... existing FD read unchanged ...
}
```
> Note: `sessions_api.js` runs in stub context where `process.platform` is spoofed to `darwin`. Capture `REAL_PLATFORM` at module top (or accept an injected platform for testability) rather than reading the spoofed live value — otherwise the guard would *always* take the macOS branch even on Linux. **Planner must decide the exact import mechanism** (this module does not currently import `REAL_PLATFORM`).

### frame-fix-wrapper.js four guards (PLAT-01)
```javascript
// All four behaviors are Linux-compensation hacks — gate behind REAL_PLATFORM === 'linux':
// 1. global-shortcut default (lines 536-544): wrap the config.json Ctrl+Alt+Space write
// 2. TMPDIR fix + os.tmpdir patch (lines 566-579): macOS has no EXDEV problem (single APFS volume)
// 3. disclaimer binary creation + child_process intercept (lines 602-660): real binary exists on macOS
// 4. window-all-closed handler (line 917): macOS Dock convention — let the asar handle quit
//    (line 1226 path is ALREADY gated REAL_PLATFORM === 'linux' — leave as-is)
// VM bundle marker creation (lines 581-596): ARCHITECTURE.md notes the asar checks for the bundle
//    regardless of platform — planner must decide whether to keep it unguarded on macOS or skip.
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `@electron/fuses ^1.8.0` (per STACK.md) | `^2.1.2` latest, Node>=22 | 2.x line current 2026-06 | Pin 2.1.2; re-confirm `FuseV1Options` enum names during gate |
| Inject before-asar via `--require`/`NODE_OPTIONS` | Install-time fuse-flip + asar repack + re-sign | macOS fuses ENABLED | The only viable injection vector on macOS; runtime injection is blocked |
| Session dir `local-agent-mode-sessions` | Possibly `claude-code-sessions` / `LocalAgentModeSessions` on newer builds | v1.1.4498+ (single GitHub issue, MEDIUM) | MUST verify empirically (PATH-03) before writing the constant |

**Deprecated/outdated:**
- npm-global Claude CLI install path: deprecated early 2026 — not relevant to Phase 1 (binary discovery is PROC-01, Phase 2) but noted for accuracy.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `flipFuses` should target `Contents/MacOS/Claude` (where STACK.md read the wire); 2.1.2 still exposes `FuseV1Options.EnableEmbeddedAsarIntegrityValidation`/`.OnlyLoadAppFromAsar` | Code Examples / Stack | If the fuse wire lives in the `Electron Framework` binary instead, the flip silently no-ops and the launch gate fails — caught by the gate itself (low residual risk) |
| A2 | `ditto`/`cp -R` of the official app preserves enough structure for re-sign to succeed without re-downloading | Install Sequence | If copy drops symlinks/xattrs, re-sign may fail — `ditto` is the safe choice; verify in gate |
| A3 | The `ElectronAsarIntegrity` plist key path is `:ElectronAsarIntegrity:Resources/app.asar:hash` and `Info.plist` may be binary (PlistBuddy-safe) | Code Examples | Wrong keypath → integrity check still fails → launch crash; verify with `plutil -p Info.plist` first |
| A4 | macOS session dir constant differs from Linux and must be read from the asar | dirs.js / PATH-03 | Hardcoding the wrong name → "Projects directory not found"; this is exactly why PATH-03 mandates the empirical read |
| A5 | `enable-cowork.py` is likely a no-op on macOS (gate already returns supported on real darwin) but is still safe to run | enable-cowork / Pitfall 15 | If the regex aborts, the install step fails loudly — mitigated by dry-run-first |
| A6 | Keeping the VM-bundle marker creation (frame-fix lines 581-596) unguarded on macOS is harmless | frame-fix guards | If the asar's macOS path treats a fake bundle differently, could interfere — planner should decide explicitly |
| A7 | `@electron/fuses` 2.x `resetAdHocDarwinSignature: true` is sufficient for the *Framework binary* re-sign, and the *bundle-level* `codesign --force --deep` handles the rest | Code Examples | If fuse-flip leaves the binary in a state the deep sign can't reseal, ordering of flip-vs-sign matters — verify in gate |

## Open Questions

1. **Does the fuse-flipped + repacked + re-signed bundle actually launch under hardened runtime?** (Pitfall 3, ARCHITECTURE Open Q1 — LOW confidence)
   - What we know: both fuses are ENABLED; ad-hoc re-sign + de-quarantine is the standard escape.
   - What's unclear: whether the hardened runtime + disabled `OnlyLoadAppFromAsar` permits the patched asar to load.
   - Recommendation: **This is the Phase-1 gate (D-06.1).** Build the thin throwaway flip→repack(no-op)→hash→sign→launch script first. PASS → lock the pipeline. FAIL → fallback to a separately-installed `electron` binary loading our `.asar-cache/app.asar` (D-07).

2. **Is `CLAUDE_CODE_OAUTH_TOKEN` present in macOS `vm.spawn()` env vars?** (Pitfall 6, PROC-02 — MEDIUM/LOW)
   - What we know: original macOS auth went through a VM MITM proxy, so the token may be absent.
   - What's unclear: whether the native asar still includes it.
   - Recommendation: **Read `LocalAgentModeSessionManager` in the macOS asar now (D-06.2).** Phase 1 only needs the answer recorded; if absent, flag loudly for Phase 2 (D-07) and add the finding to CLAUDE.md.

3. **What is the exact macOS session directory name constant?** (PATH-03 — MEDIUM)
   - What we know: Linux uses `local-agent-mode-sessions`; a GitHub issue suggests `claude-code-sessions` on v1.1.4498+; `asar_adapter.js` hardcodes `LocalAgentModeSessions` as the macOS form.
   - What's unclear: which the *current installed* macOS build constructs.
   - Recommendation: grep the extracted asar (`grep -rIoE 'local-agent-mode-sessions|LocalAgentModeSessions|claude-code-sessions'`) and use the literal it constructs. Blocks `dirs.js`.

4. **`@electron/fuses` version + API surface (2.1.2 vs documented 1.8.0).**
   - Recommendation: pin `^2.1.2`; confirm `FuseV1Options` names + `flipFuses` target binary during the gate. Update STACK.md's stale `^1.8.0` reference.

5. **Which binary does `flipFuses` target — `Contents/MacOS/Claude` or the `Electron Framework`?**
   - Recommendation: STACK.md read the wire from `Contents/MacOS/Claude`; start there. The gate's launch result confirms correctness.

6. **Keep or skip `enable-cowork.py` and the VM-bundle-marker block on macOS?**
   - Recommendation: dry-run `enable-cowork.py`; if no-op, document and keep (harmless) unless it errors. For the VM-bundle markers (A6), decide explicitly during planning.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| `@electron/fuses` | INST-01 fuse-flip | install via npm | ^2.1.2 (latest, verified on registry) | none — required |
| `@electron/asar` | INST-02 repack | ✓ (devDependency) | ^3.2.0 | none — required |
| `codesign` | INST-04 | ✓ (macOS built-in) | system | none |
| `plutil` / `PlistBuddy` | INST-03 | ✓ (macOS built-in) | system | the other tool |
| `xattr` | INST-05 | ✓ (macOS built-in) | system | none |
| `ditto` | copy step | ✓ (macOS built-in) | system | `cp -R` |
| Python 3 | `enable-cowork.py` | ✓ (project requirement) | 3.x | none |
| `/Applications/Claude.app` (official, signed) | source bundle | must be installed by user | v1.569.0+ | none — user installs Claude Desktop first |
| A physical/VM **macOS host** (Apple Silicon or Intel) | the entire gate + launch test | runner-dependent — current dev host is macOS (darwin 25.5) | macOS 26.x | none — cannot validate the gate without a Mac |

**Missing dependencies with no fallback:**
- A macOS host with the official Claude Desktop installed is mandatory to *validate* the gate. The CONTEXT was authored on macOS, so this is satisfied for the dev loop, but the planner should treat "run on a real Mac" as a hard prerequisite task, not an assumption.

**Missing dependencies with fallback:**
- Bundled Electron binary launch → separately-installed `electron` npm binary (D-07 fallback path).

## Security Domain

> `security_enforcement` is not disabled in config; included. This phase is mostly bundle/packaging, but it touches code-signing trust and a credential path.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | partial | OAuth token flows through `safeStorage`→Keychell→`vm.spawn` env; preserve bundle identifier so Keychain entry resolves (Pitfall 12). Do NOT inject `ANTHROPIC_AUTH_TOKEN` (CLAUDE.md auth invariant). |
| V3 Session Management | no | Not touched in Phase 1 |
| V4 Access Control | partial | TCC App Management / Gatekeeper / quarantine are the macOS access-control gates this phase navigates |
| V5 Input Validation | partial | Path-traversal guards in `dirs.js` (`isPathSafe`, `translateVmPathStrict`) MUST remain intact through the darwin branch — do not weaken them |
| V6 Cryptography | partial | SHA256 integrity hash + ad-hoc code signature — use system tools, never hand-roll |
| V12 Files & Resources | yes | Avoid writing into the signed bundle (disclaimer Pitfall 5); operate on the `~/Applications` copy |

### Known Threat Patterns for macOS Electron bundle patching

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Modified bundle rejected as "damaged" | DoS (self-inflicted) | Ad-hoc re-sign + de-quarantine after every repack |
| Orphaned Keychain credential after identity change | Spoofing/Repudiation | Preserve bundle identifier on `codesign -` |
| Slopsquatted fuse/asar tooling | Tampering | Both packages are first-party `@electron` scope, registry-verified |
| Token leaked in logs during spawn-env debugging | Information Disclosure | Use `redactForLogs()` per CLAUDE.md when logging spawn env to answer PROC-02 |
| Path-traversal via crafted session path on the new macOS root | Tampering | Keep `isPathSafe`/`translateVmPathStrict` guards in the darwin branch |

## Project Constraints (from CLAUDE.md)

- **Node-only stubs, no Swift, no compiled native code** — survives Claude Desktop updates without recompilation. All Phase 1 changes are JS branches + shell.
- **Additive / platform-conditional only** — the Linux 215+ test suite (`node --test tests/node/current-path/*.test.cjs`) MUST stay green. Run it after each stub edit.
- **Only the 4 established asar patch categories** — macOS applies exactly 2 (entry-point redirect + stub replacement); titlebar + resource-path skipped. No NEW patch categories without explicit discussion (INST-02).
- **Auth invariant:** Never inject `ANTHROPIC_AUTH_TOKEN`; never override/delete `CLAUDE_CODE_OAUTH_TOKEN`; never set `ANTHROPIC_API_KEY` to the OAuth token. (Phase 1 doesn't spawn, but the empirical read must not perturb this.)
- **Security:** Auth-related env var values never logged unredacted (`redactForLogs()`); spawned commands use argument arrays, never string interpolation; paths under `SESSIONS_BASE` validated with `isPathSafe()`.
- **`ipc-handler-setup.js` is an untracked build artifact** — not in scope for Phase 1 edits.
- **Use `trace()` for debug logging** where the stub trace facility exists.

## Per-Requirement Implementation & Acceptance

| Requirement | Implementation approach | Acceptance check |
|-------------|------------------------|------------------|
| INST-01 | `@electron/fuses` `flipFuses()` disabling fuses 4 & 5 on the copied bundle's Framework/Claude binary | `npx @electron/fuses read --app ~/Applications/Claude.app` shows both OFF |
| INST-02 | `asar extract` → patch (entry-point redirect + `@ant/claude-swift/js/index.js` stub) → `asar pack`; titlebar/resource-path NOT applied | repacked asar contains our stub marker; `index.pre.js` untouched for titlebar/resource strings |
| INST-03 | `shasum -a 256` of repacked asar → PlistBuddy write to `:ElectronAsarIntegrity:Resources/app.asar:hash` | `plutil -p Info.plist` shows the new hash == `shasum` output |
| INST-04 | `codesign --force --deep --sign - ~/Applications/Claude.app` | `codesign --verify --deep --strict` exits 0; `codesign -dv` identifier unchanged |
| INST-05 | `xattr -dr com.apple.quarantine ~/Applications/Claude.app` | `xattr -r ~/Applications/Claude.app` shows no `com.apple.quarantine` |
| INST-06 | `launch-macos.sh` runs `open -a` (or direct electron) with zero Linux flags | grep launch-macos.sh: no `--password-store`/`--ozone`/`--wayland`/`--class`/`GlobalShortcutsPortal` |
| PATH-01 | `createDirs()` darwin branch → `~/Library/Application Support/Claude` | `createDirs({platform:'darwin',homeDir})` returns the macOS root; Linux branch unchanged |
| PATH-02 | `DEFAULT_FILESYSTEM_PATH_ALIASES = []` when `REAL_PLATFORM==='darwin'` | new test: darwin → empty alias list; linux → existing aliases |
| PATH-03 | Use the empirically-grepped session dir constant in `dirs.js` | constant matches the literal the asar constructs (grep output) |
| PLAT-01 | 4 guards in frame-fix-wrapper gated `REAL_PLATFORM==='linux'` | `frame_fix_wrapper.test.cjs` green; new assertions that darwin skips TMPDIR/disclaimer/shortcut/window-all-closed |
| PLAT-04 | `readAuthTokenFromFileDescriptor` returns null when not Linux | `sessions_api.test.cjs` green; new assertion: non-linux → null without touching `/proc` |

## Recommended Plan Ordering

1. **Wave 0 — Empirical-Unknowns Gate (D-06, blocking).** Thin throwaway script: copy → flip fuses → repack no-op asar → hash → re-sign → de-quarantine → launch. Plus three asar greps (session dir name PATH-03, OAuth token PROC-02, `enable-cowork.py` dry-run). Output: go/no-go + recorded findings. If launch FAILS → switch to separate-electron fallback before continuing.
2. **Wave 1 — `dirs.js` darwin branch (PATH-01/03).** Everything derives from it; lock it second using the PATH-03 constant from Wave 0. Run test suite.
3. **Wave 2 — parallel stub edits:** `asar_adapter.js` (PATH-02), `frame-fix-wrapper.js` 4 guards (PLAT-01), `sessions_api.js` (PLAT-04). Run test suite after each.
4. **Wave 3 — `install-macos.sh`** end-to-end (copy → fuses → extract → 2 patches → repack → hash → re-sign → de-quarantine), modeled structurally on `install.sh` but NOT sharing code (D-04).
5. **Wave 4 — `launch-macos.sh`** with the D-08 drift warning; exercises the whole bundle. Manual launch acceptance + Spotlight/Dock check (D-02).

## Sources

### Primary (HIGH confidence)
- `.planning/research/STACK.md` — fuse states, asar/bundle structure, `ElectronAsarIntegrity` hash, Electron version, patches-not-needed (verified vs live v1.569.0)
- `.planning/research/ARCHITECTURE.md` — file-by-file change spec, build-order dependencies, patch matrix
- `.planning/research/PITFALLS.md` — 15 pitfalls with phase tags and detection signals
- `.planning/research/SUMMARY.md` — install sequence, phase ordering rationale, gaps-to-address
- Codebase: `stubs/cowork/dirs.js`, `stubs/cowork/asar_adapter.js` (lines 16-31, 113-156), `stubs/cowork/sessions_api.js` (lines 151-169), `stubs/frame-fix/frame-fix-wrapper.js` (lines 528-660, 893-919, 1226, 727), `install.sh`, `launch.sh`, `tests/node/current-path/*` (dirs/asar_adapter/frame_fix/sessions_api tests exist)
- `npm view @electron/fuses version` → 2.1.2 (published 2026-06-05) `[VERIFIED: npm registry]`
- `CLAUDE.md` — auth invariants, patch workflow, security rules
- `Electron Fuses` + `Electron ASAR Integrity` official docs (cited in STACK.md)

### Secondary (MEDIUM confidence)
- GitHub anthropics/claude-code #29373 — session dir migration to `claude-code-sessions` (single issue; PATH-03 must verify)
- GitHub electron #43233 — safeStorage Keychain name mismatch after re-sign (Pitfall 12)

### Tertiary (LOW confidence)
- ARCHITECTURE.md inference on Electron binary invocation under hardened runtime — resolved only by the Wave 0 launch gate
- `CLAUDE_CODE_OAUTH_TOKEN` presence on macOS spawn env — resolved only by reading the macOS asar

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — verified vs live bundle; one version correction (fuses 2.1.2)
- Install pipeline: HIGH on the steps, LOW on the launch-success unknown → gated in Wave 0
- Stub changes: HIGH — all five are small additive branches with existing tests and exact line refs
- Pitfalls: HIGH — code-traced; auth/session-name remain MEDIUM and are empirically gated

**Research date:** 2026-06-24
**Valid until:** 2026-07-24 (30 days) — but re-verify the fuse-flip launch result and PATH-03 constant against the *currently installed* Claude Desktop version at plan-execution time, since Squirrel may have updated the official bundle.
