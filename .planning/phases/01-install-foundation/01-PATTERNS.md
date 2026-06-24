# Phase 1: Install & Foundation - Pattern Map

**Mapped:** 2026-06-24
**Files analyzed:** 6 (2 new scripts, 4 modified stubs)
**Analogs found:** 6 / 6

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `install-macos.sh` (NEW) | config / install script | batch (extract→patch→repack→sign) | `install.sh` | role-match (Linux variant; D-04 no shared code) |
| `launch-macos.sh` (NEW) | config / launch script | batch (repack→flag-assembly→launch) | `launch.sh` | role-match (Linux variant; D-04 no shared code) |
| `stubs/cowork/dirs.js` (MODIFY) | utility / path module | transform (options → path roots) | self (existing `createDirs()` branch idiom) | exact (in-file branch) |
| `stubs/cowork/asar_adapter.js` (MODIFY) | utility / path-alias module | transform (alias list build) | self (existing module-load constants) | exact (in-file gate) |
| `stubs/frame-fix/frame-fix-wrapper.js` (MODIFY) | provider / bootstrap wrapper | event-driven (app lifecycle guards) | self (existing `REAL_PLATFORM === 'linux'` guards) | exact (replicate existing idiom) |
| `stubs/cowork/sessions_api.js` (MODIFY) | service / auth-token reader | file-I/O (FD read) | self + `asar_adapter.js` module-top REAL_PLATFORM capture | role-match (needs capture idiom imported) |

## Pattern Assignments

### `stubs/cowork/dirs.js` (utility, transform) — PATH-01, PATH-03

**Analog:** self — `createDirs(options)` already accepts injectable `env`/`homeDir`; add a `platform` branch.

**Current options-injection idiom** (lines 87-90) — the read-first anchor for the new `platform` resolution:
```javascript
const env = options && options.env && typeof options.env === 'object' ? options.env : process.env;
const homeDir = options && typeof options.homeDir === 'string' && options.homeDir.trim()
  ? path.resolve(options.homeDir)
  : os.homedir();
```
Follow the SAME shape for platform: `const platform = (options && options.platform) || process.platform;`

**Current XDG/config-root block to branch** (lines 93-106) — these are the lines that become the `else` (Linux) branch; a `darwin` branch must compute `claudeConfigRoot = ~/Library/Application Support/Claude` BEFORE the cowork-specific XDG roots:
```javascript
const xdgConfigHome = resolveAbsoluteDirectory(env.XDG_CONFIG_HOME, path.join(homeDir, '.config'));
// ... xdgDataHome / xdgCacheHome / xdgStateHome / xdgRuntimeDir ...
const claudeConfigRoot = path.join(xdgConfigHome, 'Claude');        // line 103 — darwin overrides this
const claudeLogsDir = path.join(claudeConfigRoot, 'logs');
const claudeLocalAgentRoot = path.join(claudeConfigRoot, 'local-agent-mode-sessions'); // line 105 — PATH-03 constant
const claudeVmBundlesDir = path.join(claudeConfigRoot, 'vm_bundles');
```

**Derived path that cascades** (line 129) — `/sessions` base derives from `claudeLocalAgentRoot`; fixing `claudeConfigRoot` for darwin cascades automatically:
```javascript
claudeSessionsBase: path.join(claudeLocalAgentRoot, 'sessions'),
```

**PATH-03 caveat:** the literal `'local-agent-mode-sessions'` (line 105) MUST be confirmed against the macOS asar grep (Wave 0). `asar_adapter.js:13` hardcodes the macOS form as `LocalAgentModeSessions` — these disagree; the empirical grep resolves which the current build constructs.

**Test parity:** `tests/node/current-path/dirs.test.cjs` already calls `createDirs({env, homeDir})` (lines 28-30, 48-57) but does NOT yet pass `platform`. New darwin-branch assertions slot in identically by adding `platform: 'darwin'`. Linux branch must stay byte-identical so existing assertions (e.g. line 38 `claudeConfigRoot === '/home/tester/.config/Claude'`) stay green.

---

### `stubs/cowork/asar_adapter.js` (utility, transform) — PATH-02

**Analog:** self — module-load constants (lines 8-14) already capture `os.homedir()` and XDG config at module top. Add a `REAL_PLATFORM` capture alongside them and gate the alias array.

**Current module-top constants** (lines 8-14) — the read-first anchor; insert `const REAL_PLATFORM = process.platform;` here (before any spoof takes hold):
```javascript
const os = require('os');
const _homeDir = os.homedir();
const _xdgConfigHome = (typeof process.env.XDG_CONFIG_HOME === 'string' && process.env.XDG_CONFIG_HOME.trim())
  ? path.resolve(process.env.XDG_CONFIG_HOME)
  : path.join(_homeDir, '.config');
const _legacyLocalAgentRoot = path.join(_homeDir, 'Library', 'Application Support', 'Claude', 'LocalAgentModeSessions');
const _xdgLocalAgentRoot = path.join(_xdgConfigHome, 'Claude', 'local-agent-mode-sessions');
```

**Current alias array to gate** (lines 16-31) — wrap the entire literal in a darwin ternary returning `[]`:
```javascript
const DEFAULT_FILESYSTEM_PATH_ALIASES = [
  { from: _legacyLocalAgentRoot, to: _xdgLocalAgentRoot },
  // project-specific aliases (lines 23-30) ...
];
```
Target shape (PATH-02): `const DEFAULT_FILESYSTEM_PATH_ALIASES = REAL_PLATFORM === 'darwin' ? [] : [ ...existing ];`

**Pitfall 11 (alias inversion):** on darwin the `from` (`~/Library/Application Support/...`) is the REAL path and `to` (XDG) does not exist — the alias inverts. `rewriteAliasedFilePath()` (lines 113-156) already short-circuits when the input path exists (line 117), but per Pitfall 11 do NOT rely on that guard alone — empty the list explicitly on darwin.

---

### `stubs/frame-fix/frame-fix-wrapper.js` (provider, event-driven) — PLAT-01

**Analog:** self — `REAL_PLATFORM` is captured at line 528 and the established guard idiom `if (REAL_PLATFORM === 'linux')` is already used at lines 382, 480, 1039, 1096, 1226, 1333, 1378. Replicate it for the four currently-unguarded blocks. DO NOT introduce a new mechanism.

**Capture point** (line 528) — the canonical idiom, already present:
```javascript
const REAL_PLATFORM = process.platform;
```
Spoof getter (line 727) returns `REAL_PLATFORM` only inside our code: `get() { return _inOurCode ? REAL_PLATFORM : 'darwin'; }`.

**Already-gated reference idiom** (line 1226) — the planner replicates THIS exact pattern for the four unguarded blocks; do NOT double-fix this one:
```javascript
win.prependListener('close', (event) => {
  if (REAL_PLATFORM === 'linux' && !shuttingDown) {
    setImmediate(() => gracefulQuit('Window closed'));
  }
});
```

**Guard 1 — global-shortcut default** (lines 536-544): the `config.json` `Ctrl+Alt+Space` write. Wrap the `try { ... }` block.

**Guard 2 + 3 — TMPDIR fix + disclaimer block** (lines 566-664): a single `try { ... } catch` currently wraps TMPDIR/os.tmpdir patch (566-579), VM bundle markers (581-596), AND the disclaimer binary creation + `child_process` intercept (602-661). Read-first anchor — the disclaimer write that Pitfall 5 flags (lines 609-615) computes a path INSIDE the signed bundle on macOS:
```javascript
const disclaimerDir = path.join(path.dirname(process.resourcesPath), 'Helpers');
const disclaimerBin = path.join(disclaimerDir, 'disclaimer');
fs.mkdirSync(disclaimerDir, { recursive: true, mode: 0o755 });
fs.writeFileSync(disclaimerBin, '#!/bin/sh\nexit 127\n', { mode: 0o444 }); // overwrites real binary on macOS → invalidates signature
```
Note A6 open question: VM-bundle marker creation (lines 581-596) — planner decides explicitly whether to keep unguarded or fold into the linux guard.

**Guard 4 — window-all-closed handler** (lines 917-919) — currently UNCONDITIONAL; this is the one Pitfall 13 flags. Wrap behind `REAL_PLATFORM === 'linux'` so macOS Dock convention is left to the asar:
```javascript
registerElectronAppListener(null, 'window-all-closed', () => {
  gracefulQuit('All windows closed');
}, 'window-all-closed');
```
(`gracefulQuit` defined at lines 901-913; signal handlers at 921-922 are a separate concern — planner decides scope.)

---

### `stubs/cowork/sessions_api.js` (service, file-I/O) — PLAT-04

**Analog:** `asar_adapter.js:8` module-top REAL_PLATFORM-capture idiom (this module does NOT currently import or capture it).

**Current FD-read function** (lines 151-169) — read-first anchor; the `/proc/self/fd/` read at line 163 ENOENTs on macOS:
```javascript
function readAuthTokenFromFileDescriptor(authFileDescriptor, readTextFileSync) {
  const normalizedFd = Number(authFileDescriptor);
  if (!Number.isInteger(normalizedFd) || normalizedFd < 3 || normalizedFd > 9) {
    return null;
  }
  const readFile = typeof readTextFileSync === 'function' ? readTextFileSync : fs.readFileSync;
  const rawToken = readFile('/proc/self/fd/' + normalizedFd, 'utf8'); // Linux procfs — absent on macOS
  // ...
}
```

**Testability trap (CRITICAL):** the module runs in stub context where `process.platform` is spoofed to `darwin`. A naive `if (process.platform !== 'linux') return null;` would ALWAYS take the macOS branch — even on Linux — breaking the FD read and the existing `sessions_api.test.cjs`. Capture `const REAL_PLATFORM = process.platform;` at module top (module currently starts at line 1 with `const { execFileSync } = require('child_process');` — no platform capture exists) OR accept an injected platform param for testability. The guard must read the captured value, not live `process.platform`. New test assertion: non-linux → `null` without touching `/proc`.

---

### `install-macos.sh` (config, batch) — INST-01..05, PATH/PLAT none

**Analog:** `install.sh` — structural template only (D-04: NO shared code, NO `lib/patch-common.sh` refactor). Reuse the section ORDER and helper-function style, swap Linux-specific steps for macOS bundle steps.

**Reusable structure to model on:**
- Header/config block (`install.sh:21-45`): `set -euo pipefail`, `WORK_DIR=$(mktemp -d)`, `cleanup()` trap, color vars.
- Log helpers (`install.sh:51-56`): `log_info/log_success/log_warn/log_error/die/command_exists`. Copy verbatim style.
- asar extract step (`install.sh:441-484`): finds `Claude.app/Contents/Resources/app.asar`, runs `asar extract "$asar_file" "$target_dir"`. macOS variant extracts to `macos-app-extracted/` (separate from `linux-app-extracted/`).
- Stub baking (`install.sh:491-530`): copies `@ant/claude-swift/js/index.js`, frame-fix wrapper/entry, and `cowork/*.js`. macOS reuses the SAME stub-copy logic.
- enable-cowork.py invocation (`install.sh:586-599`): script-dir-preferred resolution + `python3 "$patch_script" "$index_js"`. macOS runs DRY-RUN first (Pitfall 15).
- Entry-point patch (`install.sh:601-606`): `sed -i 's|"main":...index.pre.js"|"main": "frame-fix-entry.js"|'`. macOS KEEPS this (INST-02).

**Patch-category divergence (INST-02 — only 2 of 4 on macOS):**
- KEEP: entry-point redirect (line 605), stub replacement (lines 514-527).
- SKIP: titlebar patch (lines 609-613), resource-path patch (lines 619-626). STACK.md verified neither string exists in the macOS `index.pre.js`; gate them OFF explicitly.

**macOS-only steps with NO Linux analog (first-party tools — Don't Hand-Roll):** ditto copy `/Applications/Claude.app` → `~/Applications/`; `@electron/fuses` `flipFuses()` (INST-01); `asar pack` → `Info.plist` hash via PlistBuddy (INST-03); `codesign --force --deep --sign -` (INST-04); `xattr -dr com.apple.quarantine` (INST-05). These are net-new; see RESEARCH.md "Code Examples" for exact invocations.

---

### `launch-macos.sh` (config, batch) — INST-06, D-08

**Analog:** `launch.sh` — structural template (D-04: no shared code).

**Reusable structure to model on:**
- Repack-if-stale block (`launch.sh:130-148`): `find ... -nt "$ASAR_FILE"` → `asar pack`. macOS variant repacks into the `~/Applications/Claude.app` bundle, then MUST re-run hash + re-sign + de-quarantine after every repack (Pitfall 2).
- Electron-args assembly (`launch.sh:274-281`): the `_electron_args=( ... )` array. macOS variant is the INVERSE — it must contain NONE of these Linux flags (INST-06, Pitfall 14):
```bash
_electron_args=(
  "./${ASAR_FILE}"
  ${_sandbox_flag}
  --password-store="$PASSWORD_STORE"   # OMIT on macOS — breaks safeStorage Keychain
  --enable-features=GlobalShortcutsPortal  # OMIT — Linux portal
  --class=Claude                       # OMIT — X11/Wayland WM class
)
```
Also omit Wayland/Ozone exports (`launch.sh:217-218`). macOS invocation is `open -a "$APP"` (or direct electron for the dev loop).

**Net-new for launch-macos.sh — D-08 drift warning** (no Linux analog): before launch, `codesign --verify --deep --strict "$HOME/Applications/Claude.app"` and grep the repacked asar for our stub marker; on failure print "patches missing — re-run install-macos.sh" then launch anyway. See RESEARCH.md Pattern 2.

## Shared Patterns

### REAL_PLATFORM capture-before-spoof
**Source:** `stubs/frame-fix/frame-fix-wrapper.js:528` (`const REAL_PLATFORM = process.platform;`), spoof getter at line 727.
**Apply to:** `asar_adapter.js` (add capture at module top ~line 8), `sessions_api.js` (add capture at module top ~line 1), `dirs.js` (via `options.platform || process.platform`), `frame-fix-wrapper.js` (reuse existing capture).
**Why:** `frame-fix-wrapper.js` spoofs `process.platform` to `darwin` and `os.platform()` too. Branching on live `process.platform` inside any stub loaded after the wrapper ALWAYS sees `darwin`. Capture the real value at module load; never branch on `os.platform()` or live `process.platform`.

### Established `REAL_PLATFORM === 'linux'` guard idiom
**Source:** `stubs/frame-fix/frame-fix-wrapper.js:1226` (already-correct reference).
```javascript
if (REAL_PLATFORM === 'linux') {
  // Linux-compensation behavior (TMPDIR, disclaimer, quit-on-close, shortcut default)
} // on darwin: do nothing — real macOS env is already correct
```
**Apply to:** all four frame-fix-wrapper guards (PLAT-01). Replicate exactly; do not invent a parallel mechanism or platform file.

### Options-injection for test parity
**Source:** `stubs/cowork/dirs.js:87-90` (`createDirs` already injects `env`/`homeDir`); `tests/node/current-path/dirs.test.cjs:28-30`.
**Apply to:** `dirs.js` `platform` resolution, and any new helper. Keep every branch drivable by injected `{platform, homeDir, env}` so the 215+ Linux test suite exercises both branches without a real macOS process. Linux branch must stay byte-identical.

### Install/launch shell scaffolding (structural, NOT shared code)
**Source:** `install.sh:21-56` (config + log helpers), `launch.sh:274-281` (arg array).
**Apply to:** `install-macos.sh`, `launch-macos.sh`. D-04 mandates SEPARATE files — copy the scaffolding STYLE, do not extract a shared library or modify the Linux scripts.

## No Analog Found

No phase-1 file lacks an analog. The macOS-only install steps (fuse-flip, plist hash, codesign, xattr, ditto) have no in-repo precedent but are first-party tool invocations fully specified in RESEARCH.md "Code Examples" / "Don't Hand-Roll" — the planner sources those directly rather than copying repo code.

| Concern | Role | Data Flow | Reason |
|---------|------|-----------|--------|
| `@electron/fuses` flip step | install sub-step | binary edit | No fuse-flip precedent (Linux uses no fuses); use RESEARCH.md example |
| `Info.plist` hash update | install sub-step | transform | No plist editing in repo; use PlistBuddy per RESEARCH.md |
| `codesign` / `xattr` / `ditto` | install sub-steps | batch | macOS-built-in sealing; no Linux analog |

## Metadata

**Analog search scope:** `stubs/cowork/`, `stubs/frame-fix/`, `install.sh`, `launch.sh`, `tests/node/current-path/`
**Files scanned:** dirs.js, asar_adapter.js, sessions_api.js, frame-fix-wrapper.js, install.sh, launch.sh, dirs.test.cjs
**Pattern extraction date:** 2026-06-24

## PATTERN MAPPING COMPLETE
