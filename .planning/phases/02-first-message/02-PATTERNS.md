# Phase 2: First Message - Pattern Map

**Mapped:** 2026-06-24
**Files analyzed:** 3 modified files
**Analogs found:** 3 / 3

## File Classification

| Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---------------|------|-----------|----------------|---------------|
| `stubs/@ant/claude-swift/js/index.js` | utility (binary resolver) | request-response | `stubs/cowork/dirs.js` (platform-branch pattern) | role-match |
| `stubs/@ant/claude-native/index.js` | utility (URL opener) | request-response | `stubs/@ant/claude-swift/js/index.js` (execFile + platform branch) | exact |
| `stubs/frame-fix/frame-fix-wrapper.js` | middleware (bootstrap wrapper) | event-driven | self (existing `REAL_PLATFORM` capture at line 532) | exact |

---

## Pattern Assignments

### `stubs/@ant/claude-swift/js/index.js` — `resolveClaudeBinaryPath()` (PROC-01)

**Change:** Add macOS candidates array branched on `REAL_PLATFORM`, parallel to the existing `linuxCandidates` array.

**Analog:** `stubs/cowork/dirs.js:115-116` — platform branch on `platform === 'darwin'`

**Existing function to extend** (lines 175–231):
```javascript
function resolveClaudeBinaryPath() {
  // 1. Prefer Claude Desktop's downloaded claude-code-vm roots
  for (const vmRoot of DIRS.claudeVmRoots) {
    try {
      const entries = fs
        .readdirSync(vmRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort(compareSemverDesc);
      for (const version of entries) {
        const candidate = path.join(vmRoot, version, 'claude');
        if (fs.existsSync(candidate)) {
          trace('Resolved Claude binary (claude-code-vm): ' + candidate);
          return candidate;
        }
      }
    } catch (e) {
      trace('claude-code-vm root not available: ' + vmRoot + ' (' + e.message + ')');
    }
  }

  // 2. On Linux, find the native Claude Code CLI binary
  if (process.env.CLAUDE_CODE_PATH) {
    const envPath = process.env.CLAUDE_CODE_PATH;
    if (fs.existsSync(envPath)) {
      trace('Resolved Claude binary (CLAUDE_CODE_PATH): ' + envPath);
      return envPath;
    }
  }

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
  for (const candidate of linuxCandidates) {
    try {
      if (fs.existsSync(candidate)) {
        trace('Resolved Claude binary (Linux): ' + candidate);
        return candidate;
      }
    } catch (_) { /* skip */ }
  }

  // Last resort: let PATH resolve it
  trace('No Claude binary found at known paths, falling back to PATH lookup');
  return 'claude';
}
```

**Platform-branch analog** (`stubs/cowork/dirs.js:115-116`):
```javascript
const claudeConfigRoot = platform === 'darwin'
  ? path.join(homeDir, 'Library', 'Application Support', 'Claude')
  : path.join(xdgConfigHome, 'Claude');
```

**Target pattern — replace the `linuxCandidates` block with a REAL_PLATFORM branch:**
```javascript
// At module scope (after frame-fix-wrapper sets it):
const REAL_PLATFORM = global.__coworkRealPlatform || 'linux';

// Inside resolveClaudeBinaryPath(), replace step 2 comment and linuxCandidates block:

  // 2. Find the native Claude Code CLI binary (env override applies to both platforms)
  if (process.env.CLAUDE_CODE_PATH) {
    const envPath = process.env.CLAUDE_CODE_PATH;
    if (fs.existsSync(envPath)) {
      trace('Resolved Claude binary (CLAUDE_CODE_PATH): ' + envPath);
      return envPath;
    }
  }

  const home = os.homedir();

  if (REAL_PLATFORM === 'darwin') {
    const macCandidates = [
      '/opt/homebrew/bin/claude',               // Apple Silicon Homebrew (primary)
      '/usr/local/bin/claude',                  // Intel Homebrew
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
    for (const candidate of linuxCandidates) {
      try {
        if (fs.existsSync(candidate)) {
          trace('Resolved Claude binary (Linux): ' + candidate);
          return candidate;
        }
      } catch (_) { /* skip */ }
    }
  }

  // Last resort: let PATH resolve it
  trace('No Claude binary found at known paths, falling back to PATH lookup');
  return 'claude';
```

---

### `stubs/@ant/claude-native/index.js` — `AuthRequest.start()` (PLAT-03)

**Change:** Platform-branch `execFile` opener on `REAL_PLATFORM` so macOS uses `open` instead of `xdg-open`.

**Analog:** `stubs/@ant/claude-swift/js/index.js:219-226` — same `try { if (fs.existsSync(candidate)) ... } catch (_) {}` pattern; `execFile` with argument array already used in claude-native.

**Existing code to modify** (lines 132–136):
```javascript
const { execFile } = require('child_process');
execFile('xdg-open', [url], (err) => {
  if (err) console.error('[claude-native] Failed to open browser:', err.message);
});
```

**Target pattern — add `REAL_PLATFORM` at module scope, branch the opener:**
```javascript
// At module scope (top of file, after existing requires):
const REAL_PLATFORM = global.__coworkRealPlatform || process.platform;

// Replace lines 132-136 with:
const { execFile } = require('child_process');
const opener = REAL_PLATFORM === 'darwin' ? 'open' : 'xdg-open';
execFile(opener, [url], (err) => {
  if (err) console.error('[claude-native] Failed to open browser:', err.message);
});
```

**Security note:** `execFile` with an argument array (not string interpolation) is the established pattern. `ALLOWED_AUTH_ORIGINS` allowlist check at line 126 already validates `url` before reaching `execFile`. No change to that validation.

---

### `stubs/frame-fix/frame-fix-wrapper.js` — `NO_MITM_PROXY` constant + `global.__coworkRealPlatform` (PLAT-02 + platform propagation)

**Changes:**
1. Add `global.__coworkRealPlatform = REAL_PLATFORM;` immediately after line 532.
2. Add `const NO_MITM_PROXY = true;` near the same block (after `REAL_PLATFORM` capture).
3. Update the `patchBridgeForwardEvent()` comment block (lines 147–151) to replace "On Linux there's no proxy" with platform-neutral `NO_MITM_PROXY` language.

**Existing `REAL_PLATFORM` capture** (lines 532–534):
```javascript
const REAL_PLATFORM = process.platform;
const REAL_ARCH = process.arch;
const DIRS = createDirs();
```

**Target pattern for lines 532–534 block:**
```javascript
const REAL_PLATFORM = process.platform;
const REAL_ARCH = process.arch;
const DIRS = createDirs();
global.__coworkRealPlatform = REAL_PLATFORM;  // expose for stubs loaded after spoof
const NO_MITM_PROXY = true;                   // neither macOS nor Linux has a VM MITM proxy
```

**Existing spoof getter** (lines 748–751) — for ordering reference only, do not change:
```javascript
Object.defineProperty(process, 'platform', {
  get() { return _inOurCode ? REAL_PLATFORM : 'darwin'; },
  configurable: true
});
```

**Existing comment to replace** (lines 147–151):
```javascript
// The asar's sessions-bridge class has a forwardEvent method that drops
// "result" and "stream_event" types. On macOS the VM's MITM proxy
// forwards those to CCR instead. On Linux there's no proxy, so we patch
// forwardEvent to stop dropping them — the bridge transport (already
// connected) will POST them to CCR directly.
```

**Target replacement comment:**
```javascript
// The asar's sessions-bridge class has a forwardEvent method that drops
// "result" and "stream_event" types. When NO_MITM_PROXY is true (i.e., no VM
// proxy in path), we patch forwardEvent to stop dropping them — the bridge
// transport (already connected) will POST them to CCR directly.
// On macOS the original VM's MITM proxy would have forwarded those to CCR,
// but our stub bypasses the VM entirely. Neither macOS nor Linux has a proxy.
```

**Behavioral constraint (D-07):** The `patchBridgeForwardEvent()` IIFE at lines 156–224 must remain unconditional — no `if (NO_MITM_PROXY)` gate. `NO_MITM_PROXY` is documentation only. The IIFE body that references "Linux" at line 169 (`// needed on Linux since there's no VM proxy`) should also be updated to neutral language.

---

## Shared Patterns

### `REAL_PLATFORM` — authoritative pre-spoof platform value
**Source:** `stubs/frame-fix/frame-fix-wrapper.js:532`
**Apply to:** All stubs loaded after `frame-fix-wrapper.js` that need platform detection
```javascript
// Set in frame-fix-wrapper.js (before spoof getter at line 748):
const REAL_PLATFORM = process.platform;
global.__coworkRealPlatform = REAL_PLATFORM;

// Read in late-loaded stubs (claude-native, claude-swift):
const REAL_PLATFORM = global.__coworkRealPlatform || process.platform;
// Note: the fallback to process.platform is safe because:
// - In tests: global.__coworkRealPlatform may not be set, process.platform is real
// - In production: the global is always set before any stub is require()d
```

### Platform-branch pattern
**Source:** `stubs/cowork/dirs.js:115-116`
**Apply to:** Any file with macOS vs Linux divergent behavior
```javascript
if (REAL_PLATFORM === 'darwin') {
  // macOS-specific path
} else {
  // Linux path (unchanged)
}
```

### `execFile` with argument array (security constraint)
**Source:** `stubs/@ant/claude-native/index.js:133-136`
**Apply to:** All OS-level command invocations
```javascript
const { execFile } = require('child_process');
execFile('open', [url], (err) => {         // argument array — never string interpolation
  if (err) console.error('[module] Failed: ' + err.message);
});
```

### `trace()` for debug logging
**Source:** `stubs/@ant/claude-swift/js/index.js:188`
**Apply to:** All new code paths that need observability
```javascript
trace('Resolved Claude binary (macOS): ' + candidate);
// Auth values: always wrap with redactForLogs() before passing to trace()
```

---

## No Analog Found

None — all three modified files have direct analogs in the codebase.

---

## Metadata

**Analog search scope:** `stubs/` directory (all subdirectories)
**Files read:** 4 (claude-swift/js/index.js, claude-native/index.js, frame-fix-wrapper.js, dirs.js)
**Pattern extraction date:** 2026-06-24
