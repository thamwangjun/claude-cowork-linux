---
slug: enable-cowork-gate-not-found
status: resolved
trigger: "install-macos.sh fails at enable-cowork.py step — Platform-gate function not found in macos-app-extracted/.vite/build/index.js. Searched known patterns (xPt, wj) and regex fallback. enable-cowork.py exits rc=1; minified gate-function name likely drifted on a Claude Desktop update."
created: 2026-06-24
updated: 2026-06-24
resolved: 2026-06-24
human_verified: true
---

# Debug Session: enable-cowork-gate-not-found

## Symptoms

- **Expected behavior:** `enable-cowork.py` matches the platform-gate function in the
  macOS `.vite/build/index.js` and rewrites it to return `{status:"supported"}` (plus
  rewrites `getHostPlatform()` to `"darwin-x64"`), so install-macos.sh completes the
  patch step. Phase 1 gate (2026-06-24) recorded the gate minified as `qEr()` and a
  successful dry-run MATCH/PATCH.
- **Actual behavior:** Script aborts at the cowork-gate step. enable-cowork.py prints
  "Platform-gate function not found", reports it searched known patterns (`xPt`, `wj`)
  and a regex fallback, and exits rc=1.
- **Error messages:**
  `ERROR: Platform-gate function not found in .../macos-app-extracted/.vite/build/index.js`
  `Searched for known patterns (xPt, wj) and regex fallback.`
  `[ERROR] enable-cowork.py failed to match the gate function (rc=1).`
- **Timeline:** Phase 1 validation (2026-06-24) confirmed enable-cowork.py MATCHED and
  PATCHED against the then-current macOS index.js (gate name `qEr`). Now failing —
  consistent with a Claude Desktop bundle update changing the minified name and/or the
  surrounding code shape that the regex fallback keys on.
- **Reproduction:** Run `./install-macos.sh` on macOS host; fails at "cowork gate:
  running enable-cowork.py".

## Notes / leads

- enable-cowork.py has hardcoded known patterns (`xPt`, `wj`) AND a regex fallback. Both
  missed. The Phase 1 finding said the gate was `qEr` — so the hardcoded list may even
  predate that. Question: did the minified NAME drift, or did the code SHAPE the regex
  matches on drift (e.g. `{status:"unsupported"}` literal, process.platform check)?
- The Linux resource-path patch lesson (CLAUDE.md) is directly relevant: minifier renames
  identifiers between builds; robust patches must key on stable structure, not names.
- Target file: macos-app-extracted/.vite/build/index.js (the freshly-extracted bundle is
  on disk from the failed install run — inspect it directly).

## Evidence

- found: No knowledge-base file exists (.planning/debug/knowledge-base.md absent) — no prior
  pattern to match. Phase 0 complete, no candidate.
- found: Target bundle present at macos-app-extracted/.vite/build/index.js (14.46 MB minified),
  freshly extracted from the failed install run.
- found: The cowork platform-gate function is now minified as `o3r()` (Phase 1 saw `qEr`;
  KNOWN_PATTERNS only has `xPt`, `wj`). Full body:
  `function o3r(){var t;const A="darwin",e=process.arch;if(e!=="x64"&&e!=="arm64")return{status:"unsupported"...unsupported_architecture};if(!((t=co.files[A])!=null&&t[e]))return{status:"unsupported"...unsupported_architecture};if(aAA().major<14)return{status:"unsupported"...unsupported_os_version};try{...vm.isVirtualizationSupported()...}catch{}return{status:"supported"}}`
- found: SHAPE CHANGE (the real reason both matchers miss): the function no longer reads
  `process.platform`. Platform is the literal `const A="darwin"`; the first guard checks
  `process.arch` (x64/arm64), the second checks `co.files["darwin"][arch]`, the third checks
  macOS major < 14, the fourth checks virtualization. There is NO `process.platform` read and
  NO `!=="darwin"` comparison anywhere in this function.
- found: Confirmed regex incapacity — running the script's exact PLATFORM_GATE_RE against the
  current bundle returns `None`. The regex requires `const \w+=process.platform;` and/or
  `\w+!=="darwin"`; neither token exists in o3r. So the regex fallback is structurally unable
  to match this build. (41 `!=="darwin"` occurrences exist elsewhere, but none in the gate.)
- found: Call chain — public cowork-support fn is `zoe()` (feature "yukonSilver"). It does
  `const A=c3r();if(A)return A;if(PBA)return PBA;const e=o3r();if(e.status!=="supported")return Aj(e)`
  then checks secureVmEnabled. Patching `o3r()` to unconditionally `return{status:"supported"}`
  is the correct minimal target — matches the existing patch output shape and lets zoe() proceed.

## Resolution

- root_cause: enable-cowork.py cannot locate the cowork platform-gate because BOTH matchers
  are name/shape-specific and the upstream build refactored the gate. (1) The minified name
  drifted to `o3r` (not in the hardcoded `xPt`/`wj` list). (2) More fundamentally, the gate's
  CODE SHAPE changed: it no longer reads `process.platform` or compares `!=="darwin"` — the
  platform is now a hardcoded literal `const A="darwin"` and the function gates on `process.arch`,
  `co.files`, macOS version, and virtualization instead. The regex fallback keys on the old
  `process.platform`/`!=="darwin"` structure, so it returns no match against the new gate.
- fix: Updated enable-cowork.py matchers (only that file changed). (a) Added `o3r` to
  KNOWN_PATTERNS with the new header prefix `function o3r(){var t;const A="darwin",e=process.arch;`.
  (b) Added a structure-anchored primary regex COWORK_GATE_RE
  `function (\w+)\(\)\{(?:var \w+;)?const \w+="darwin",\w+=process\.arch;` that keys on the
  darwin-literal + process.arch header (survives name drift) and lets find_function_bounds()
  brace-count the body. (c) Kept the legacy PLATFORM_GATE_RE as a second fallback for
  pre-refactor builds; patch_file() now tries COWORK_GATE_RE first, then PLATFORM_GATE_RE.
  (d) Updated docstring and the not-found error message. Exit-code contract preserved
  (0=patched, 2=already-applied, 1=not-found).
- files_changed: enable-cowork.py
- verification: On a fresh copy of macos-app-extracted/.vite/build/index.js —
  (1) RUN 1 prints "SUCCESS: Patched ... o3r() now returns {status:\"supported\"}" and
  "getHostPlatform() patched", rc=0. The brace-counted o3r is exactly
  `function o3r(){return{status:"supported"}}/*cowork-patched*/`.
  (2) getHostPlatform throw replaced: HOST_PLATFORM_THROW_RE has zero remaining matches and
  `return"darwin-x64"` is present (1x); the 2 leftover "Unsupported platform" strings are an
  unrelated MCP log + a `return{status:Error}` form, correctly untouched.
  (3) RUN 2 (idempotent re-run) prints "Already patched", rc=2 — matches install-macos.sh
  CR-02 contract (die only on rc=1).
  (4) `node --check` on the patched bundle: SYNTAX OK (baseline also OK) — string replacement
  did not corrupt the 14 MB minified bundle.

## Current Focus

- hypothesis: CONFIRMED and FIXED. Gate refactored to `o3r()` (darwin-literal + process.arch
  shape); matchers updated to key on that stable structure.
- next_action: RESOLVED. Human verification complete.

## Human Verification

- verified: 2026-06-24 — developer ran `./install-macos.sh` end-to-end on the macOS host and
  confirmed the fix ("confirmed fixed"). The cowork-gate step now passes (enable-cowork.py
  matches `o3r()` via the new structure-anchored COWORK_GATE_RE and patches it to return
  `{status:"supported"}`), and the sealed bundle launches with Cowork enabled. Session
  resolved and archived.
