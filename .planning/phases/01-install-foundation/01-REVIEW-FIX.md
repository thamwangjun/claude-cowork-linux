---
phase: 01-install-foundation
fixed_at: 2026-06-24T00:00:00Z
review_path: .planning/phases/01-install-foundation/01-REVIEW.md
iteration: 1
findings_in_scope: 12
fixed: 11
skipped: 1
status: partial
---

# Phase 1: Code Review Fix Report

**Fixed at:** 2026-06-24
**Source review:** .planning/phases/01-install-foundation/01-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 12 (fix_scope = all — Critical, Warning, and Info)
- Fixed: 11
- Skipped: 1

All fixes were applied in an isolated git worktree, committed atomically (one
commit per finding), and verified with `node -c` / `python3 ast.parse` /
`bash -n` plus the affected test files. The full `tests/node/current-path/*`
suite passes (469/469) after all fixes.

## Fixed Issues

### CR-01: Unguarded resourcesPath rewrite breaks macOS resource resolution

**Files modified:** `stubs/frame-fix/frame-fix-wrapper.js`
**Commit:** 7272f80
**Applied fix:** Gated the top-of-file IIFE (which rewrites
`process.resourcesPath` to a Linux XDG path) behind `if (process.platform ===
'linux')`. Used a local `process.platform` read rather than the canonical
module-scope `REAL_PLATFORM` const because that const is declared later (line
549) and is in its temporal dead zone at module-load time when this block runs.
On macOS the block is now skipped, so `resourcesPath` resolves natively inside
the signed `.app` as INST-02 assumes.

### CR-02: Failed cowork-gate patch swallowed, then a signed "complete" bundle ships

**Files modified:** `enable-cowork.py`, `install-macos.sh`
**Commit:** 65d6459
**Applied fix:** `enable-cowork.py` now distinguishes outcomes via exit code —
`2` for an idempotent already-applied re-run (marker present), `0` for a fresh
successful patch, `1` for gate-pattern-not-found. `install-macos.sh` captures
`rc=$?` in the failure branch and `die`s on any non-zero rc except `2`, with a
diagnostic pointing at the likely minified-name drift. A half-patched bundle is
no longer sealed and ad-hoc-signed.

### WR-01: OAuth/session token placed in curl argv (visible in process listing)

**Files modified:** `stubs/cowork/sessions_api.js`
**Commit:** 9ccbab9
**Applied fix:** Added `buildCurlConfig(request)` that emits a curl config
(`header = "..."` lines, with backslash/quote escaping) carrying ALL request
headers including the auth token. `buildCurlRequestArgs` no longer pushes `-H`
headers onto argv; instead it passes `--config -` and `defaultRequestSync` feeds
the config via `execFileSync`'s `input` (stdin). The token therefore never
appears in `ps -ef` / `/proc/<pid>/cmdline`. Request body stays in argv (payload,
not a credential) so stdin is free for the config. Existing
`buildCurlRequestArgs` timeout/method test still passes (18/18).

### WR-02: `--force` / `--yes` flag advertised but a no-op (dead variable)

**Files modified:** `install-macos.sh`
**Commit:** 557fcae
**Applied fix:** Wired `INSTALL_FORCE` into `copy_bundle`: an interactive
`read -p` confirmation now guards the destructive `rm -rf "$COPY_APP"` when a
prior copy exists, and `--force`/`--yes` skips the prompt. Updated the usage
header to document the flag's effect.

### WR-03: `set -o pipefail` makes identifier-extraction pipelines fragile

**Files modified:** `install-macos.sh`
**Commit:** dda537f
**Applied fix:** Both `official_id` and `copy_id` codesign-extraction pipelines
now end in `|| true` so a non-zero codesign cannot abort the script via
pipefail, and each is followed by an explicit `[[ -n ... ]] || die` so a
silently-empty identifier is fatal rather than skipping the Pitfall-12 identifier
comparison. The comparison itself was tightened to no longer be gated on
`-n "$official_id"`.

### WR-04: Stub-marker drift check passes if the marker string ever drifts

**Files modified:** `install-macos.sh`, `launch-macos.sh`
**Commit:** 760a77f
**Applied fix:** `bake_stubs()` now asserts (`grep -qF`) that the literal
`[claude-swift-stub]` is present in the Swift stub source and `die`s if absent,
so the marker `launch-macos.sh`'s `drift_check` relies on can never silently
diverge from the source. Added a cross-reference comment next to `STUB_MARKER`
in `launch-macos.sh`.

### WR-05: `disown` under `set -e` and `$!` after detach in --electron mode

**Files modified:** `launch-macos.sh`
**Commit:** 166c4a1
**Applied fix:** `launch_electron` now captures `pid=$!` BEFORE `disown` (so the
reported PID is never stale/empty), then does a `sleep 1` + `kill -0 "$pid"`
liveness poll and `die`s if the child exited immediately — a damaged bundle is
reported instead of being claimed as "Launched."

### IN-01: `legacyClaudeAppSupportRoot` removal comment is stale orientation noise

**Files modified:** `stubs/cowork/dirs.js`
**Commit:** a033115
**Applied fix:** Removed the stale tombstone comment from the `createDirs`
return object. The darwin branch (lines ~115-117) is self-documenting.

### IN-02: `canonicalizeHostPath` partial-resolution loop has an unreachable tail return

**Files modified:** `stubs/cowork/dirs.js`
**Commit:** f48a5c2
**Applied fix:** Annotated the terminal `return hostPath` explaining it is a
defensive guarantee for exotic FS errors where even `realpathSync('/')` could
fail, and is otherwise unreachable for well-formed absolute inputs. No behavior
change.

### IN-03: Duplicated IPC-arg splitting logic across two files

**Files modified:** `stubs/cowork/asar_adapter.js`,
`stubs/frame-fix/frame-fix-wrapper.js`,
`tests/node/current-path/frame_fix_wrapper.test.cjs`
**Commit:** 03f2ebc
**Applied fix:** Exported `isElectronIpcEvent` / `splitIpcArgs` / `joinIpcArgs`
from `asar_adapter.js` and imported them into the wrapper, deleting the wrapper's
near-verbatim `isPotentialIpcEvent` / `splitHandlerArgs` / `joinHandlerArgs`
copies and updating the two call sites. The wrapper's VM-extraction test
(`frame_fix_wrapper.test.cjs`) injects the three helpers into its sandbox context
the same way it already injects the other adapter-imported helpers, so the
extracted helper block resolves them. All 86 adapter/wrapper/ipc tests pass.

### IN-04: Empty/no-op patch-category comments add maintenance weight

**Files modified:** `install-macos.sh`
**Commit:** 936b69c
**Applied fix:** Added a post-condition assertion after the entry-point sed —
`grep -q 'frame-fix-entry.js' "$pkg_json" || die ...` — so a macOS
`package.json` schema change that stops the `"main"` pattern from matching fails
loudly instead of silently treating "pattern absent" as "already redirected"
(which would ship a bundle whose wrapper never loads).

## Skipped Issues

### WR-06: Committed "throwaway" gate script carries dead code and an unfulfilled fallback

**File:** `scripts/macos-gate/gate-fuse-launch.js:73, 106-107`
**Reason:** skipped — file already absent. The finding's primary recommended fix
is "Delete the file per its own stated lifecycle." The file
`scripts/macos-gate/gate-fuse-launch.js` does not exist in the working tree and
is not tracked in git (`git ls-files scripts/macos-gate/` is empty, no commit
history). The recommended remediation is therefore already satisfied — there is
nothing to delete or rewrite. The file was listed in REVIEW.md's
`files_reviewed_list` but is no longer present (likely already removed per its
own "Deleted after the gate" lifecycle).
**Original issue:** Two defects in committed gate code — a mutable
`flippedBinary` whose promised Framework-binary fallback was never implemented,
and a captured-but-unused `identifier` codesign read with a self-admitted-broken
trailing comment.

---

_Fixed: 2026-06-24_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
