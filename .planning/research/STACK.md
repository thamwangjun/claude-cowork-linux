# Technology Stack: macOS Native Port

**Project:** Claude Cowork Linux — macOS Extension
**Researched:** 2026-04-15
**Confidence:** HIGH (all critical claims verified against the live `/Applications/Claude.app` installation on the development machine)

---

## The Core Constraint: macOS Electron Security Fuses

Before any stack recommendation makes sense, the security posture of Claude Desktop on macOS must be understood. This was verified directly by reading the fuse wire from `/Applications/Claude.app/Contents/Frameworks/Electron Framework.framework/Electron Framework` using `@electron/fuses`.

| Fuse | State | Implication |
|------|-------|-------------|
| `RunAsNode` | DISABLED | `ELECTRON_RUN_AS_NODE=1` is ignored |
| `EnableNodeOptionsEnvironmentVariable` | DISABLED | `NODE_OPTIONS=--require` is ignored |
| `EnableNodeCliInspectArguments` | DISABLED | `--inspect`, `--require` CLI flags are ignored |
| `EnableEmbeddedAsarIntegrityValidation` | **ENABLED** | Electron validates `app.asar` content against a SHA256 hash in `Info.plist` before loading |
| `OnlyLoadAppFromAsar` | **ENABLED** | Electron only loads app code from `app.asar`; directory fallback is disabled |

**Evidence:** Direct fuse wire read, Claude Desktop v1.569.0, macOS 26.4. Source: `node -e "const { getCurrentFuseWire } = require('@electron/fuses'); getCurrentFuseWire('/Applications/Claude.app/Contents/MacOS/Claude').then(...)"`.

**What this means for the macOS port:** Every injection mechanism that works on typical Electron apps is blocked. The `--require` approach cannot bootstrap our code before the asar loads. This forces a specific install-time patching approach described below.

---

## Asar and Bundle Structure (VERIFIED)

**App.asar location:** `/Applications/Claude.app/Contents/Resources/app.asar`

**Package.json `main` field inside asar:** `.vite/build/index.pre.js` (identical to Linux)

**Native addons in `app.asar.unpacked`** (alongside the asar, not inside it):
```
app.asar.unpacked/node_modules/
  @ant/
    claude-native/
      claude-native-binding.node       ← macOS-native keyboard/auth bindings
    claude-swift/
      build/Release/
        swift_addon.node               ← THE Swift VM addon (Apple Virtualization.framework)
        computer_use.node              ← Computer use bindings
  node-pty/
    build/Release/
      pty.node
      spawn-helper
```

**CRITICAL: `@ant/claude-swift` entry point is `js/index.js`, NOT `swift_addon.node` directly.**

The `@ant/claude-swift/package.json` inside the asar has `"main": "js/index.js"`. The `js/index.js` file does the platform check and loads `swift_addon.node` conditionally:

```javascript
if (process.platform !== "darwin") {
  throw new Error("This module is only available on macOS");
}
const native = require("../build/Release/swift_addon.node");
// ... sets up this.vm, this.quickAccess, etc.
if (process.platform === "darwin") {
  module.exports = new SwiftAddon();
} else {
  module.exports = {};
}
```

This means: the `js/index.js` inside the asar is the replacement target — exactly as the Linux port already replaces it.

**Code signature seals both `app.asar` and the `.node` files in `app.asar.unpacked`:**

From `_CodeSignature/CodeResources` (verified directly):
- `Resources/app.asar` — has a SHA256 hash in the sealed resources list
- `Resources/app.asar.unpacked/node_modules/@ant/claude-swift/build/Release/swift_addon.node` — has a SHA256 hash
- All 901 resources are sealed with `codesign --sign "Developer ID Application: Anthropic PBC (Q6L2SF6YDW)"`

The app has `Sealed Resources version=2` with runtime hardening (`flags=0x10000`).

**`ElectronAsarIntegrity` hash in Info.plist** (verified):
```
"ElectronAsarIntegrity" => {
  "Resources/app.asar" => {
    "algorithm" => "SHA256"
    "hash" => "f74288171186210e87e3d4ffe5781af4bc1bddd6a353406f0545c135b00d8ef3"
  }
}
```
Electron checks this hash at load time because `EnableEmbeddedAsarIntegrityValidation` is enabled.

---

## Patches NOT Needed on macOS

The Linux install applies 4 patches. On macOS, 2 of them are irrelevant:

| Linux Patch | macOS Status | Reason |
|-------------|--------------|--------|
| Cowork feature gate (`enable-cowork.py`) | **NEEDED** | macOS already has the feature enabled natively — the IPC handler registration is present. However, on macOS the asar calls `vm.spawn()` on the real Swift addon which starts the VM. We still need to replace `js/index.js` to bypass this. |
| Entry point (`package.json` main redirect) | **NEEDED** | macOS asar also has `"main": ".vite/build/index.pre.js"`. Our frame-fix-wrapper must load before it, same as Linux. |
| macOS titlebar removal (sed on `index.js`) | **NOT NEEDED** | Verified: macOS `index.pre.js` does not contain `titleBarStyle`, `titleBarOverlay`, or `trafficLightPosition`. |
| Resource path patch (sed on `index.js`) | **NOT NEEDED** | Verified: macOS `index.pre.js` does not reference `resourcesPath`. On macOS, `app.isPackaged` is true and `process.resourcesPath` correctly points into the app bundle. |

**Evidence:** Direct content search of extracted `.vite/build/index.pre.js` from the macOS app.asar, Claude Desktop v1.569.0.

---

## Recommended Install-Time Stack

### The Only Viable Approach: Disable Fuses + Patch Asar + Ad-hoc Re-sign

Because all runtime injection mechanisms are blocked, the macOS port uses the same install-time patching approach as Linux. The additional step is disabling the two blocking fuses and re-signing with ad-hoc.

**Step-by-step install sequence:**

1. **Disable ASAR integrity fuses** using `@electron/fuses` `flipFuses()` on the Electron Framework binary:
   - Disable `EnableEmbeddedAsarIntegrityValidation` (fuse index 4)
   - Disable `OnlyLoadAppFromAsar` (fuse index 5)

2. **Extract, patch, and repack `app.asar`** (same as Linux):
   - Change `package.json` `"main"` → `"frame-fix-entry.js"` (entry point redirect)
   - Replace `node_modules/@ant/claude-swift/js/index.js` with our JS stub
   - macOS-specific: do NOT apply titlebar or resource path patches

3. **Update `Info.plist` ElectronAsarIntegrity hash** to match the new asar:
   - Compute SHA256 of the repacked asar
   - Write to `Contents/Info.plist` under `ElectronAsarIntegrity.Resources/app.asar.hash`

4. **Ad-hoc re-sign the entire app bundle:**
   ```bash
   codesign --force --deep --sign - /Applications/Claude.app
   ```
   This replaces the Developer ID signature with a local ad-hoc signature. Gatekeeper won't block local ad-hoc signed apps (no quarantine attribute after local modification).

5. **Remove quarantine attribute** (if present):
   ```bash
   xattr -dr com.apple.quarantine /Applications/Claude.app
   ```

**Why ad-hoc re-sign is acceptable for this project:**
- The project is explicitly out-of-scope for distribution (PROJECT.md: "macOS distribution, packaging, code signing, notarization — out of scope")
- The project targets developer use, not end-user distribution
- The `com.apple.security.virtualization` entitlement (present in the app) is only needed for the VM, which this project bypasses entirely
- Loss of Developer ID signature does not affect functionality for the macOS port's goal

**Why NOT just replace `swift_addon.node`:**
The `.node` file is sealed in the code signature. Replacing it breaks `codesign --verify`. Even with ad-hoc re-signing, the `.node` replacement approach is unnecessary because we replace `js/index.js` (inside the asar) which is the actual entry point. The `.node` file becomes dead code when `js/index.js` never loads it.

### Core Tools Required

| Tool | Version | Purpose | Install |
|------|---------|---------|---------|
| `@electron/fuses` | ^1.8.0 | Read/write Electron fuse wire in the Framework binary | `npm install @electron/fuses` |
| `@electron/asar` | ^3.2.0 | Extract, list, repack `app.asar` (already in devDependencies) | `npm install @electron/asar` |
| `codesign` | system | Ad-hoc re-sign the app bundle | macOS built-in (`/usr/bin/codesign`) |
| `plutil` | system | Read/write `Info.plist` for hash update | macOS built-in (`/usr/bin/plutil`) |
| `Node.js` | >=22.0.0 | Run the install script and fuse-flipping | Existing project requirement |
| `Python` | 3.x | Run `enable-cowork.py` AST patch (if cowork gate still needed on macOS) | Existing project requirement |

All core tools except `@electron/fuses` are already present in the project. Adding `@electron/fuses` as a devDependency is the only new npm addition needed.

---

## macOS Path Conventions

### `dirs.js` Changes Required

The current `dirs.js` is Linux/XDG-only. macOS uses `~/Library/Application Support/` instead of `~/.config/`.

**Path mapping:**

| Purpose | Linux (XDG) | macOS |
|---------|-------------|-------|
| Claude Desktop config root | `$XDG_CONFIG_HOME/Claude/` → `~/.config/Claude/` | `~/Library/Application Support/Claude/` |
| Local agent mode sessions | `~/.config/Claude/local-agent-mode-sessions/` | `~/Library/Application Support/Claude/LocalAgentModeSessions/` |
| Sessions base | `~/.config/Claude/local-agent-mode-sessions/sessions/` | `~/Library/Application Support/Claude/LocalAgentModeSessions/sessions/` |
| Cowork logs | `~/.local/state/claude-cowork/logs/` | `~/Library/Logs/claude-cowork/` (or keep `~/.local/state/` — no convention violation) |

**Evidence:** The `asar_adapter.js` already has the macOS path hardcoded as `_legacyLocalAgentRoot = path.join(homeDir, 'Library', 'Application Support', 'Claude', 'LocalAgentModeSessions')`. This is the path the upstream asar constructs on macOS. The current alias rewrites this TO the XDG path on Linux; on macOS it should be the canonical path used directly.

**`dirs.js` implementation approach:** Add `process.platform === 'darwin'` branching in `createDirs()`. The platform-spoofing (frame-fix-wrapper sets `process.platform` to `'darwin'`) complicates this — `dirs.js` must read the REAL platform, not the spoofed one. Use `global.__coworkDirs` cache initialized before spoofing starts.

### Session VM Path Translation

The asar passes `/sessions/<name>/mnt/.claude` as `CLAUDE_CONFIG_DIR` (the VM-internal path). On macOS this path convention is the same — the path translation logic in `dirs.js` and `stubs/@ant/claude-swift/js/index.js` is platform-agnostic and requires no changes beyond updating `SESSIONS_BASE` to the macOS path.

The `/sessions/` root symlink points to `SESSIONS_BASE`. On macOS, `SESSIONS_BASE` becomes `~/Library/Application Support/Claude/LocalAgentModeSessions/sessions/`.

---

## Claude Code CLI Discovery on macOS

### Install Paths (ordered by priority)

| Method | Binary Path | Notes |
|--------|-------------|-------|
| Native installer (recommended) | `~/.local/bin/claude` | Same path as Linux. `curl -fsSL https://claude.ai/install.sh \| bash` installs here. AUTO-UPDATES. |
| Homebrew (stable) | `/opt/homebrew/bin/claude` (Apple Silicon) or `/usr/local/bin/claude` (Intel) | Cask: `brew install --cask claude-code`. Does NOT auto-update. |
| Homebrew (latest) | Same paths as above | Cask: `brew install --cask claude-code@latest` |
| npm global (deprecated) | Via `npm root -g` + `@anthropic-ai/claude-code/cli.js` | Deprecated since early 2026. Present on this machine: `~/.local/share/mise/installs/node/24.14.1/bin/claude` (mise-managed npm). |

**Evidence:** Official Claude Code docs at `code.claude.com/docs/en/setup`. Native installer uninstall instructions confirm `rm -f ~/.local/bin/claude`. Homebrew formulae confirmed at `formulae.brew.sh/cask/claude-code`.

**Observed on this development machine:** `which claude` → `~/.local/share/mise/installs/node/24.14.1/bin/claude` (mise-managed npm install). This is NOT in the standard `resolveClaudeBinaryPath()` search.

### Recommended Discovery Order for `resolveClaudeBinaryPath()` on macOS

```javascript
const MACOS_CLAUDE_SEARCH_PATHS = [
  process.env.CLAUDE_CODE_PATH,             // explicit override
  path.join(os.homedir(), '.local', 'bin', 'claude'),  // native installer (same as Linux)
  '/opt/homebrew/bin/claude',               // Homebrew (Apple Silicon)
  '/usr/local/bin/claude',                  // Homebrew (Intel) + old npm global
  '/usr/bin/claude',                        // system-wide install
  // PATH lookup as fallback
];
```

The current Linux `resolveClaudeBinaryPath()` already checks `~/.local/bin/claude` first, which covers the native installer. The Homebrew paths (`/opt/homebrew/bin/claude` and `/usr/local/bin/claude`) need to be added as macOS-specific entries.

**Note:** On macOS, the `PATH` variable inside the Electron process may not include Homebrew's bin directory if Claude Desktop was launched from the Dock (macOS apps launched from Finder/Dock do not inherit the user's shell PATH). Explicit path checking is more reliable than `which claude` / `PATH` lookup.

---

## macOS-Specific Platform Spoofing Considerations

The frame-fix-wrapper currently spoofs `process.platform` to `'darwin'` for Linux. On macOS, the real platform IS `'darwin'`, so spoofing is a no-op. However, several behaviors in the wrapper are conditioned on the spoofed value:

- The `disclaimer` git wrapper (activated because spoofed platform = darwin) — on macOS, the REAL `Helpers/disclaimer` binary exists and works correctly, so this wrapper intercept must NOT activate
- The quit-on-close handler (suppressed on darwin) — on macOS this is correct behavior (Dock convention), so no change needed
- Platform version spoofing (macOS 14.0) — on macOS this should reflect the real version or be a no-op

The frame-fix-wrapper needs a `REAL_PLATFORM === 'darwin'` guard for the `disclaimer` wrapper to skip installing it when truly on macOS.

---

## Electron Version

Claude Desktop v1.569.0 uses Electron **40.8.5** (verified from `package.json` inside the macOS app.asar). This is consistent with the Linux extracted version (40.4.1 in the Linux repo; the macOS version is slightly newer). Both are Electron 40.x. Node.js runtime is the same version embedded in Electron — no Node.js version compatibility issues for the stub code.

---

## Sources

- Direct inspection of `/Applications/Claude.app` (Claude Desktop v1.569.0, macOS 26.4) — HIGH confidence
- `@electron/fuses` package fuse wire read: `getCurrentFuseWire('/Applications/Claude.app/Contents/MacOS/Claude')` — HIGH confidence
- `@electron/asar` extraction of `package.json`, `js/index.js`, `.vite/build/index.pre.js`, `.vite/build/index.js` from macOS app.asar — HIGH confidence
- `codesign -dv --verbose=4` and `plutil -p Info.plist` output — HIGH confidence
- `_CodeSignature/CodeResources` plist parsed directly — HIGH confidence
- [Electron Fuses documentation](https://www.electronjs.org/docs/latest/tutorial/fuses) — HIGH confidence
- [Electron ASAR Integrity documentation](https://www.electronjs.org/docs/latest/tutorial/asar-integrity) — HIGH confidence
- [Claude Code setup docs — install paths](https://code.claude.com/docs/en/setup) — HIGH confidence
- [Homebrew claude-code formulae](https://formulae.brew.sh/cask/claude-code) — HIGH confidence
- `stubs/cowork/asar_adapter.js` (existing codebase — macOS path alias already present) — HIGH confidence
- [macOS Electron injection techniques — HackTricks](https://hacktricks.wiki/en/macos-hardening/macos-security-and-privilege-escalation/macos-proces-abuse/macos-electron-applications-injection.html) — MEDIUM confidence (confirms fuse semantics)
