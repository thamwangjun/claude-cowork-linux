# Deferred Items — Phase 01 install-foundation

Out-of-scope discoveries logged during execution. NOT fixed inline (SCOPE BOUNDARY:
pre-existing, not caused by the current task's changes).

## 2026-06-24 — Plan 01-01 execution

### 6 Linux-path security tests fail when run on a macOS host

**Discovered during:** Plan 01-01 Task 1 (Linux regression check after `@electron/fuses` install).

**Failing tests (all in `tests/node/current-path/security_hardening.test.cjs`):**
- `FileSystem_$_readLocalFile reads text files with correct shape`
- `FileSystem_$_readLocalFile reads binary files as base64`
- `FileSystem_$_readLocalFile decodes URI-encoded paths`
- `refuses two-segment paths like /home/user, /var/tmp, /opt/foo`
- `symlink that resolves to a shallow path is refused (realpath catches escape)`
- `readLocalFile succeeds for paths within allowed roots` (FileSystem allowlist-only access)

**Result:** `461 tests, 455 pass, 6 fail, 0 skipped`.

**Root cause:** These tests hardcode Linux allowlist roots and Linux path literals
(`/home/user`, `/var/tmp`, `/opt/foo`) and rely on the Linux dirs.js path tree.
On a macOS (darwin) host the allowlist roots resolve differently, so the
allowlist/realpath assertions fail. This is a HOST-PLATFORM artifact, not a code
regression.

**Proof it is NOT caused by this plan's change:**
- The only code change in Plan 01-01 Tasks 1-3 is adding `@electron/fuses@^2.1.2`
  as a devDependency in `package.json`.
- `grep -rl "@electron/fuses" tests/` → no test imports it.
- `security_hardening.test.cjs` contains zero references to `fuses`.
- A devDependency addition cannot alter filesystem-path allowlist behavior.

**Disposition:** Deferred. The Linux suite is green on a Linux host (its design
environment). When Phase 1 adds the `dirs.js` darwin branch (Plan 01-02, PATH-01/03),
these tests should be revisited to inject `{ platform, homeDir }` so they exercise
the correct platform's allowlist roots on either host (see 01-PATTERNS.md "Test
parity via options injection"). Until then, on macOS these 6 are expected red.

**Not in scope for Plan 01-01** — this plan is a validation-first spike that only
adds a devDependency and throwaway gate scripts; it does not touch dirs.js or the
security allowlist.
- **[01-04] Pre-existing un-staged modification to `index.js`** discovered in the working tree at plan 01-04 start (not caused by this plan; launch-macos.sh is the only file this plan touches). Left in place per SCOPE BOUNDARY. Owner: whoever modified it / a future plan should review whether it should be committed or reverted.
