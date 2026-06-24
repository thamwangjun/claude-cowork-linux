# Phase 1 — install-foundation: Security Audit (RETROACTIVE-STRIDE)

**Audited:** 2026-06-24
**Mode:** RETROACTIVE-STRIDE (no plan-time threat model existed; register built from implementation, then each mitigation verified in code)
**ASVS Level:** 1
**block_on:** high
**Scope:** macOS port foundation — shell install/launch pipelines (`install-macos.sh`, `launch-macos.sh`) + darwin platform branches in security-sensitive Node stubs (`dirs.js`, `asar_adapter.js`, `sessions_api.js`, `frame-fix-wrapper.js`).

## Phase change set (verified against git, 20f733f^..HEAD)

Implementation files changed this phase: `install-macos.sh`, `launch-macos.sh`, `enable-cowork.py`, `stubs/cowork/dirs.js`, `stubs/cowork/asar_adapter.js`, `stubs/cowork/sessions_api.js`, `stubs/frame-fix/frame-fix-wrapper.js`, `package.json`, `CLAUDE.md`, + 7 test files.

Context-only (NOT modified this phase, confirmed via `git log`): `fetch-dmg.js`, `stubs/cowork/credential_classifier.js`. No DMG download code was touched; out of scope for this phase's verification.

## Verdict: SECURED

All 14 STRIDE threats derived from the implementation resolve to CLOSED. The two BLOCKER-class issues from `01-REVIEW.md` (CR-01 unguarded resourcesPath rewrite; CR-02 swallowed cowork-gate failure) are verified fixed in code. The WR-01 auth-token-in-argv exposure is verified fixed (token moved to curl `--config -` stdin). All 124 tests across the phase's stub suites pass, including path-traversal, CRLF-injection, FD-bounds, and the PLAT-04 darwin guard.

---

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Status | Evidence |
|-----------|----------|-----------|-------------|--------|----------|
| T-01 | Tampering / Elevation | install-macos.sh shell injection | mitigate | CLOSED | All external commands use argument arrays + fixed-constant paths under `$HOME`/`/Applications` (no string interpolation of untrusted input). `ditto`/`codesign`/`xattr`/`PlistBuddy`/`asar` invoked as arrays; flipFuses Node helper reads target from `argv` (install-macos.sh:155,174-188,336,389,401,370). `set -euo pipefail` (line 33). `bash -n` clean. Only arg parsing accepts user input and rejects unknown args (line 419 `die "Unexpected argument"`). |
| T-02 | Tampering | launch-macos.sh shell injection | mitigate | CLOSED | `open -a`/`codesign`/`grep`/`asar list` all argument arrays, fixed path `$COPY_APP` under `$HOME` (launch-macos.sh:123,139,142,181,190). Arg parser rejects unknown flags (line 83). `set -euo pipefail` (line 31). `bash -n` clean. |
| T-03 | Tampering / Repudiation | Gatekeeper deliberately weakened (ad-hoc sign + xattr de-quarantine) | accept | CLOSED | DOCUMENTED ACCEPTED RISK (see Accepted Risks Log AR-1). This is the core, intentional design of the macOS port: fuse-flip + repack requires ad-hoc re-sign + quarantine strip to launch under the hardened runtime. Mitigating controls present: operates ONLY on a user-owned `~/Applications` copy, official `/Applications/Claude.app` is never written (install-macos.sh:91-96,155 D-01); identifier preserved & asserted post-sign (lines 386-396); `codesign --verify --deep --strict` gate (line 390); quarantine-removal verified (lines 403-405). |
| T-04 | Tampering | Repack without re-seal ships a "damaged" / integrity-mismatched bundle | mitigate | CLOSED | `seal_bundle()` (hash → re-sign → de-quarantine) is structurally bound to follow `repack_asar()` in `main()` (install-macos.sh:450-451); the comment block (lines 342-357) makes "after every repack" an invariant. Info.plist `ElectronAsarIntegrity` hash recomputed from the repacked asar via PlistBuddy (lines 364-373). |
| T-05 | Spoofing / Tampering | Cowork-gate patch silently fails, ships signed app where Cowork is dead | mitigate | CLOSED | **CR-02 fix verified.** `enable-cowork.py` returns distinct exit codes: 0=fresh patch, 2=already-applied (idempotent), 1=gate-pattern-not-found (enable-cowork.py:142,149,152,154). `install-macos.sh` captures `rc=$?` as first statement in the failure branch and `die`s on any non-zero except 2 (install-macos.sh:300-313). A half-patched bundle is no longer sealed/signed. |
| T-06 | Tampering | Entry-point redirect silently no-ops, wrapper never loads | mitigate | CLOSED | **IN-04 fix verified.** Post-condition assertion after the sed: `grep -q 'frame-fix-entry.js' "$pkg_json" \|\| die` (install-macos.sh:291-292). "pattern absent" no longer aliases to "already redirected." |
| T-07 | Tampering / DoS | Drift check cries wolf if stub marker drifts; trains users to ignore warnings | mitigate | CLOSED | **WR-04 fix verified.** `bake_stubs()` asserts the literal `[claude-swift-stub]` is present in the Swift stub source via `grep -qF` and `die`s if absent (install-macos.sh:234-236), keeping `STUB_MARKER` in `launch-macos.sh:50` in sync. Drift check itself never blocks launch (D-08, launch-macos.sh:166-167). |
| T-08 | Information Disclosure | OAuth/session token visible in process listing (curl argv) | mitigate | CLOSED | **WR-01 fix verified.** `buildCurlRequestArgs` no longer pushes `-H` auth headers; all headers (incl. `Authorization: Bearer`/`Cookie: sessionKey=`) are delivered out-of-band via `curl --config -` on stdin (`input: buildCurlConfig(request)`), so the token never enters argv / `ps -ef` / `/proc/<pid>/cmdline` (sessions_api.js:96-117,119-147,154-158). Verified: the only argv credential path is `--config -`; no `-H`+token push remains. |
| T-09 | Tampering | HTTP header (CRLF) injection via auth token | mitigate | CLOSED | `buildAuthHeaders` rejects tokens containing `\r \n \0` (sessions_api.js:230-233). `escapeCurlConfigValue` additionally escapes `\` and `"` in config values defensively (lines 89-94). Tests: "buildAuthHeaders CRLF guard rejects tokens with CRLF / null bytes" pass. |
| T-10 | Information Disclosure | OAuth token logged unredacted (CLAUDE.md auth invariant) | mitigate | CLOSED | Swift stub `trace()` routes every message through `redactForLogs()` → `redactCredentials()` before BOTH console and file write, and the trace file is mode 0600 (stubs/@ant/claude-swift/js/index.js:93-106). Phase-1 plan inspection (PROC-02) read env-var KEY structure only; token VALUE never printed (01-01-SUMMARY). |
| T-11 | Elevation of Privilege | ANTHROPIC_AUTH_TOKEN injection bypasses CLI OAuth (causes 401; documented forbidden) | mitigate | CLOSED | Grep confirms NO `ANTHROPIC_AUTH_TOKEN` injection anywhere in `stubs/` (non-test). Auth flows through `CLAUDE_CODE_OAUTH_TOKEN` only (index.js:673,1535). The documented auth invariant (CLAUDE.md "DO NOT inject ANTHROPIC_AUTH_TOKEN") holds in the phase-1 code. |
| T-12 | Tampering / Elevation | Path traversal in VM→host translation & FileSystem IPC (incl. darwin branch) | mitigate | CLOSED | `translateVmPathStrict` blocks absolute paths, `..`, `../`-prefix, and enforces `isPathSafe(sessionsBase, …)` (dirs.js:170-197). `isPathSafe` uses resolved `startsWith(base + sep)` (lines 159-168). darwin `asar_adapter` alias list is explicitly `[]` so no alias can ever invert on macOS (asar_adapter.js:27-54, Pitfall 11); `rewriteAliasedFilePath` short-circuits on existing paths and constrains rewrites under `fromRoot` (lines 136-179). Tests pass in `security_hardening.test.cjs` + `mount_root_bound.test.cjs`. |
| T-13 | Tampering / Elevation | Code-signature-invalidating bundle write at runtime on macOS (disclaimer / VM markers / resourcesPath) | mitigate | CLOSED | **CR-01 fix verified.** Top-of-file resourcesPath rewrite is now gated `if (process.platform === 'linux')` (frame-fix-wrapper.js:10-28). The Pitfall-5 disclaimer write into `Helpers/disclaimer` inside the signed bundle, the TMPDIR/VM-marker writes, and the global-shortcut config write are ALL inside `shouldRunLinuxCompensations(REAL_PLATFORM)` blocks (lines 543,586,944; writes at 549,589-617,634-635). `REAL_PLATFORM` captured before the platform-spoof getter (line 532); spoof getter returns real platform only inside our code (line 749). No unguarded bundle write remains. |
| T-14 | Information Disclosure / Elevation | Linux procfs FD read (/proc/self/fd) executes on macOS (ENOENT / wrong-host token read) | mitigate | CLOSED | **PLAT-04 verified.** `readAuthTokenFromFileDescriptor` early-returns `null` when `effectivePlatform !== 'linux'` BEFORE touching `/proc/self/fd`, reading the captured `REAL_PLATFORM` (sessions_api.js:186-200). FD bounds enforced (3–9, lines 201-204). Tests: "returns null without touching /proc on darwin (PLAT-04)" and "still performs the FD read on linux" both pass. |

**Totals:** 14 threats — 13 `mitigate` CLOSED, 1 `accept` CLOSED (documented). 0 OPEN.

---

## Accepted Risks Log

### AR-1 — Deliberate Gatekeeper weakening on the patched bundle (T-03)

**Risk:** `install-macos.sh` ad-hoc re-signs (`codesign --sign -`) the patched bundle and strips `com.apple.quarantine` (`xattr -dr`). This removes the official Developer-ID notarization/Gatekeeper guarantee from the `~/Applications/Claude.app` copy. An ad-hoc signature provides integrity-binding to the local machine but NOT third-party origin authenticity; a local attacker with write access to `~/Applications/Claude.app` could tamper and re-ad-hoc-sign without a Gatekeeper prompt.

**Why accepted:** This is the irreducible, intentional core of the port. Flipping the two Electron integrity fuses and repacking `app.asar` necessarily invalidates the original Apple signature; relaunching under the hardened runtime then requires an ad-hoc re-sign + de-quarantine. There is no path to ship the patched stubs without it. The reviewed alternative (D-07, a separately-installed Electron binary loading our asar) was empirically dropped in plan 01-01 after the bundle-patching strategy proved viable (D-06.1 GO).

**Compensating controls (all present in code):**
- Official `/Applications/Claude.app` is never written — only a user-owned `~/Applications` copy is patched (install-macos.sh:91-96, ditto from official at :155, D-01).
- Bundle identifier is captured from the official bundle and asserted unchanged after re-sign; drift is fatal (install-macos.sh:386-396, Pitfall 12 — also keeps the Keychain OAuth entry resolvable).
- `codesign --verify --deep --strict` must pass post-sign or the install aborts (line 390).
- Quarantine removal is verified — any residual `com.apple.quarantine` is fatal (lines 403-405).
- Runs refuse root (line 93) and require an interactive overwrite confirmation unless `--force` (lines 143-150, WR-02 fix).
- `launch-macos.sh` re-verifies the ad-hoc signature on every launch and warns (never silently) if it has drifted (launch-macos.sh:123-128).

**Residual:** A local user who can already write to `~/Applications/Claude.app` can substitute a tampered, ad-hoc-signed bundle. This is equivalent to the trust already required to run `install-macos.sh`, and is out of scope for ASVS L1 on a single-user developer install.

---

## Unregistered Flags

None. No `## Threat Flags` section exists in any phase-1 SUMMARY (this phase predates plan-time threat modeling — RETROACTIVE-STRIDE). All new attack surface (bundle-patching pipeline, darwin stub branches, FD/curl auth handling) was enumerated into the STRIDE register above and verified.

## Informational notes (non-blocking, NOT threats)

- `setupAssetDumper` (frame-fix-wrapper.js:230-238) writes a webapp-asset dump dir under `~/.local/state/claude-cowork/logs` — a Linux-style XDG path, a dev diagnostic. On macOS it would create a stray non-`~/Library` dir but never touches the signed bundle and carries no credential. Cosmetic only.
- `01-REVIEW` WR-06 (throwaway `scripts/macos-gate/gate-fuse-launch.js` dead code) is moot — the file is absent from the working tree and untracked (01-REVIEW-FIX confirms; verified gitignored). No security impact.

---

*Auditor: Claude (gsd-security-auditor) — RETROACTIVE-STRIDE*
*ASVS Level 1 / block_on: high*
