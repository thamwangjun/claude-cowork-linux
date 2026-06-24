---
phase: 01-install-foundation
reviewed: 2026-06-24T00:00:00Z
depth: standard
files_reviewed: 17
files_reviewed_list:
  - install-macos.sh
  - launch-macos.sh
  - package.json
  - scripts/macos-gate/gate-fuse-launch.js
  - scripts/macos-gate/README-FINDINGS.md
  - stubs/cowork/asar_adapter.js
  - stubs/cowork/dirs.js
  - stubs/cowork/sessions_api.js
  - stubs/frame-fix/frame-fix-wrapper.js
  - tests/node/current-path/asar_adapter.test.cjs
  - tests/node/current-path/dirs.test.cjs
  - tests/node/current-path/frame_fix_wrapper.test.cjs
  - tests/node/current-path/ipc_overrides.test.cjs
  - tests/node/current-path/mount_root_bound.test.cjs
  - tests/node/current-path/security_hardening.test.cjs
  - tests/node/current-path/sessions_api.test.cjs
findings:
  critical: 2
  warning: 6
  info: 4
  total: 12
status: issues_found
---

# Phase 1: Code Review Report

**Reviewed:** 2026-06-24
**Depth:** standard
**Files Reviewed:** 17
**Status:** issues_found

## Summary

Phase 1 adds `darwin` branches to four stub files plus two new bash scripts
(`install-macos.sh`, `launch-macos.sh`) and the throwaway macOS gate. The
darwin branches in `dirs.js`, `asar_adapter.js`, and `sessions_api.js` are
clean: they capture `REAL_PLATFORM` at module load (before frame-fix spoofs
`process.platform` to `darwin`), gate via injectable `platform` args for test
parity, and the Linux path stays byte-identical (verified: 66 tests pass for
the reviewed stub files, 54 for mount/ipc overrides).

However the review surfaced **two BLOCKERs**. The most serious is that the
**unguarded top-of-file IIFE in `frame-fix-wrapper.js` (lines 1-19) rewrites
`process.resourcesPath` to a Linux XDG path on macOS** — directly defeating
INST-02's decision to SKIP the resource-path patch because macOS resolves
`resourcesPath` natively. The darwin-branching work guarded the *disclaimer
write* block (line 603) but missed this earlier sibling block that shares the
same Pitfall-5 hazard. The second BLOCKER is `install-macos.sh` treating a
failed `enable-cowork.py` gate patch as a non-fatal warning, then sealing and
ad-hoc-signing the bundle anyway — shipping a signed-and-"complete"-looking
app whose Cowork feature gate was never flipped.

The OAuth-token-in-curl-argv issue (WR-01) is pre-existing Linux behavior but
is in scope because `sessions_api.js` is a reviewed file and it contradicts the
module's own stated security rationale.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: Unguarded resourcesPath rewrite breaks macOS resource resolution

**File:** `stubs/frame-fix/frame-fix-wrapper.js:1-19`
**Issue:** The top-of-file IIFE runs unconditionally — it is NOT gated by
`shouldRunLinuxCompensations(REAL_PLATFORM)` like the parallel disclaimer block
at line 603. On macOS:

- `process.resourcesPath` = `~/Applications/Claude.app/Contents/Resources`
- `_existing` = `.../Contents/Helpers/disclaimer` (the real macOS binary, which
  the genuine bundle ships).
- After `install-macos.sh`'s ad-hoc re-sign by a normal (non-root) user, that
  file is owned by the user, so `_stat.uid === 0` is **false** ⇒
  `_haveSystemDisclaimer = false`.
- The block then **overwrites** `process.resourcesPath` to
  `path.join(xdgConfigHome, 'Claude', 'cowork-resources')` — a Linux XDG path
  (lines 11, 13) that does not exist on macOS.

Every downstream consumer of `process.resourcesPath` (locale `en-US.json`,
icons, the `disclaimer` block's own `path.dirname(process.resourcesPath)`) now
points at a non-existent `~/.config/Claude/cowork-resources` dir. This is the
exact failure mode INST-02 SKIPS the resource-path patch to avoid — the install
script assumes macOS resolves `resourcesPath` correctly, but this wrapper
silently sabotages it. Note also line 11 hard-codes `XDG_CONFIG_HOME`/`.config`
— Linux-only assumptions executing on a Mac.

**Fix:** Gate the whole block on the real platform, mirroring the line-603
guard. Capture `REAL_PLATFORM` once at the very top (move the `const` above this
block) and wrap:
```javascript
const REAL_PLATFORM = process.platform; // hoist to line 1
if (REAL_PLATFORM === 'linux') {
  const _fs = require('fs');
  const _path = require('path');
  const _existing = _path.join(_path.dirname(process.resourcesPath || ''), 'Helpers', 'disclaimer');
  let _haveSystemDisclaimer = false;
  try { _haveSystemDisclaimer = _fs.statSync(_existing).uid === 0; } catch (_) {}
  if (!_haveSystemDisclaimer) {
    const _xdgConfigHome = process.env.XDG_CONFIG_HOME || _path.join(require('os').homedir(), '.config');
    Object.defineProperty(process, 'resourcesPath', {
      value: _path.join(_xdgConfigHome, 'Claude', 'cowork-resources'),
      writable: true, configurable: true, enumerable: true,
    });
  }
}
```

### CR-02: Failed cowork-gate patch is swallowed, then a signed "complete" bundle ships

**File:** `install-macos.sh:268-277`
**Issue:** If `enable-cowork.py` returns non-zero (e.g. the minified gate
function name drifted on a Claude Desktop update and the regex fallback no
longer matches — exactly the scenario the README warns to "re-verify on each
update"), the script only logs `log_warn "... continuing"` and proceeds. The
pipeline then runs `repack_asar` + `seal_bundle`, recomputing the asar hash,
ad-hoc re-signing, and de-quarantining — producing a bundle that passes
`codesign --verify --deep --strict` and prints "macOS install complete!" while
the Cowork platform gate was never patched. The user gets a signed,
valid-looking app where Cowork silently does not work, with no error surfaced.
The comment even claims "patches on macOS, not a no-op," so a no-op here is a
correctness regression the script actively hides.

**Fix:** Distinguish "already applied" (idempotent re-run, OK) from "pattern not
found" (real failure). `enable-cowork.py` should exit with distinct codes; the
installer should `die` on the not-found case rather than warn-and-continue:
```bash
if python3 "$patch_script" "$index_js"; then
    log_success "  cowork gate patched"
else
    rc=$?
    # exit 2 = already applied (idempotent); anything else = pattern missing
    if [[ $rc -eq 2 ]]; then
        log_info "  cowork gate already applied — continuing"
    else
        die "enable-cowork.py failed to match the gate function (rc=$rc). The minified function name likely drifted on a Claude Desktop update — re-verify the regex before sealing a bundle."
    fi
fi
```
If the existing script cannot return granular codes, at minimum `die` on any
non-zero rather than sealing a half-patched bundle.

## Warnings

### WR-01: OAuth/session token placed in curl argv (visible in process listing)

**File:** `stubs/cowork/sessions_api.js:104-121, 127`
**Issue:** `buildCurlRequestArgs` pushes auth headers as
`args.push('-H', headerName + ': ' + headerValue)`, so the `Authorization:
Bearer <token>` (or `Cookie: sessionKey=<token>`) header — containing the live
session token — is passed in curl's **argv**. `defaultRequestSync` then runs
`execFileSync('curl', args, ...)`, making the token readable via `ps -ef` /
`/proc/<pid>/cmdline` by any local process for the lifetime of the curl call.
This directly contradicts the module's own comment block (lines 158-162):
"Read tokens from file descriptors ... Don't appear in process listings" — the
FD-read hardening is undone the moment the token is handed to curl on the
command line, and CLAUDE.md's auth-disclosure intent is violated.

**Fix:** Pass headers to curl out-of-band so they never hit argv — e.g. write
them to a temp file (0600) and use `curl -H @file`, or feed via `--config`
on stdin (`curl -K -` reading `header = "Authorization: Bearer ..."` from a pipe
the parent writes). stdin/config-file approaches keep the token off the command
line.

### WR-02: `--force` / `--yes` flag is advertised but a no-op (dead variable)

**File:** `install-macos.sh:47, 371` (and usage header line 5)
**Issue:** `INSTALL_FORCE` is initialized to 0 and set to 1 by `--force|--yes`,
but is **never read** anywhere (confirmed by shellcheck SC2034 and grep). The
usage line "Usage: ./install-macos.sh [--force]" promises behavior the script
does not implement — `copy_bundle` already `rm -rf`s any prior copy
unconditionally, so a user passing `--force` expecting a guarded overwrite gets
silent no-op semantics. Misleading at best; at worst masks the absence of a
confirmation prompt the flag name implies should be bypassable.

**Fix:** Either remove the flag and its usage line entirely, or wire it: add an
interactive confirmation before the destructive `rm -rf "$COPY_APP"` in
`copy_bundle` that `[[ $INSTALL_FORCE -eq 1 ]]` skips.

### WR-03: `set -o pipefail` makes identifier-extraction pipelines fragile

**File:** `install-macos.sh:341, 346`
**Issue:** Under `set -euo pipefail` (line 30),
`official_id=$(codesign -dv "$OFFICIAL_APP" 2>&1 | sed -n 's/^Identifier=//p')`
runs `codesign` piped into `sed`. `codesign -dv` writes to stderr (merged via
`2>&1`); if the codesign invocation ever exits non-zero (damaged/altered
official bundle) the command substitution fails the whole script via pipefail —
but the failure mode is an opaque exit, not the intended "couldn't read
identifier" diagnostic. The later guard (line 347) only fires when both ids are
non-empty, so a silently-empty `official_id` skips the Pitfall-12 identifier
check entirely instead of failing loudly.

**Fix:** Capture without aborting and validate explicitly:
```bash
official_id=$(codesign -dv "$OFFICIAL_APP" 2>&1 | sed -n 's/^Identifier=//p' || true)
[[ -n "$official_id" ]] || die "Could not read official bundle identifier — refusing to seal (Pitfall 12 check would be skipped)"
```
Treat a missing official identifier as fatal, since the whole point is to assert
the copy's identifier is unchanged.

### WR-04: Stub-marker drift check passes if the marker string ever drifts

**File:** `launch-macos.sh:47, 136-150`
**Issue:** `STUB_MARKER="[claude-swift-stub]"` is a hard-coded literal that must
exactly match the string the Swift stub logs at module load. The drift check's
entire value proposition is detecting when patches go stale, yet if the stub's
log line is ever edited (refactor, rename) the marker silently stops matching
and `drift_check` reports false drift on a perfectly-patched bundle — training
users to ignore the "re-run install-macos.sh" warning (cry-wolf). There is no
test asserting `STUB_MARKER` equals the actual string emitted by
`stubs/@ant/claude-swift/js/index.js`.

**Fix:** Add a test (or a preflight assertion in `install-macos.sh`) that greps
the stub source for the literal and fails the build if it is absent, so the
marker and the source can never silently diverge.

### WR-05: `disown` under `set -e` and `$!` after detach in --electron mode

**File:** `launch-macos.sh:187-189`
**Issue:** `"$COPY_MACOS_BINARY" &` then `disown` then logs `(PID $!)`. `disown`
removes the job from the shell's job table; `$!` still holds the last
background PID so the log is correct, but if `disown` is ever moved or the job
already exited, `$!` can report a stale/empty PID. More importantly, `--electron`
launches the bundled binary directly with zero Linux flags as intended, but
because the process is detached and the script exits immediately under
`set -e`, any immediate crash of the child (e.g. a damaged bundle) is never
observed or reported — the script prints "Launched ... (PID N)" success
regardless.

**Fix:** Capture the PID explicitly (`pid=$!`) before `disown`, and consider a
short liveness poll (as the gate script does) so a binary that dies on spawn is
reported rather than claimed as launched.

### WR-06: Committed "throwaway" gate script carries dead code and an unfulfilled fallback

**File:** `scripts/macos-gate/gate-fuse-launch.js:73, 106-107`
**Issue:** Two defects in committed code the README claims is "Deleted after the
gate" (line 3) yet is present in the tree:
1. `let flippedBinary = MACOS_BINARY;` (line 73) is declared mutable with a
   comment promising "fall back to the Electron Framework binary if the flip
   silently no-ops" (lines 40-41), but the fallback was never implemented —
   `flippedBinary` is never reassigned, so a silent fuse no-op goes undetected.
2. `const identifier = run('/usr/bin/codesign', ['-dv', COPY_APP], ...)` (line
   106) is captured but never used; the trailing comment (line 107) admits the
   capture is broken ("codesign -dv prints to stderr; capture both ... if
   empty") and then does nothing about it. Dead variable + dead comment.

**Fix:** Delete the file per its own stated lifecycle, or if it is being kept as
a reusable probe, implement the Framework-binary fallback the comment promises
and either use or remove the `identifier` read.

## Info

### IN-01: `legacyClaudeAppSupportRoot` removal comment is stale orientation noise

**File:** `stubs/cowork/dirs.js:156`
**Issue:** The trailing `// legacyClaudeAppSupportRoot removed — macOS path
doesn't exist on Linux` comment describes a deletion rather than current
behavior. On the new darwin branch the macOS app-support path very much *does*
exist and is now the primary root, so the comment is actively misleading for a
reader on the macOS port.
**Fix:** Remove the tombstone comment; the `createDirs` darwin branch (lines
115-117) is self-documenting.

### IN-02: `canonicalizeHostPath` partial-resolution loop has an unreachable tail return

**File:** `stubs/cowork/dirs.js:220-232`
**Issue:** The `while (current !== path.dirname(current))` walk returns from
inside the loop on the first `realpathSync` that succeeds; for an absolute path
the loop always reaches the filesystem root (`/`, where `dirname('/') === '/'`)
and `realpathSync('/')` cannot throw, so the final `return hostPath` (line 232)
is effectively unreachable for well-formed absolute inputs. Not a bug, but dead-
looking code that invites confusion.
**Fix:** Either annotate why the tail return exists (defensive for exotic FS
errors) or restructure so the terminal case is explicit.

### IN-03: Duplicated IPC-arg splitting logic across two files

**File:** `stubs/frame-fix/frame-fix-wrapper.js:267-305` vs
`stubs/cowork/asar_adapter.js:181-214`
**Issue:** `isPotentialIpcEvent`/`splitHandlerArgs`/`joinHandlerArgs` in the
wrapper are near-verbatim copies of `isElectronIpcEvent`/`splitIpcArgs`/
`joinIpcArgs` in `asar_adapter.js`. Two copies of IPC-event detection will drift
(one already differs only in naming), and the wrapper's copy bypasses any future
hardening added to the adapter's.
**Fix:** Export the adapter helpers and import them in the wrapper rather than
re-declaring.

### IN-04: Empty/no-op patch-category comments add maintenance weight

**File:** `install-macos.sh:281-286`
**Issue:** The SKIPPED-patch documentation is valuable, but the inline empty
`else` branch at lines 260-262 (`log_info "  entry-point: already redirected or
pattern absent — leaving as-is"`) silently treats "pattern absent" identically
to "already redirected." If the macOS `package.json` schema changes and the
`"main"` key pattern stops matching, the entry-point redirect silently does not
happen and the wrapper never loads — same hidden-failure class as CR-02 but
lower severity since the bundle would visibly fail to launch.
**Fix:** Verify post-condition: after the sed, assert
`grep -q 'frame-fix-entry.js' "$pkg_json"` and `die` if absent.

---

_Reviewed: 2026-06-24_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
