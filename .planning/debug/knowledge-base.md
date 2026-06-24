# Debug Knowledge Base

Distilled patterns from resolved debug sessions. Match new symptoms against these
entries before investigating from scratch.

---

## enable-cowork.py gate not found after Claude Desktop update

- **Slug:** enable-cowork-gate-not-found (resolved 2026-06-24)
- **Symptom:** `install-macos.sh` aborts at the cowork-gate step. enable-cowork.py prints
  `Platform-gate function not found in .../.vite/build/index.js`, reports searching known
  patterns and a regex fallback, and exits rc=1.
- **Root cause:** Both matchers in enable-cowork.py are name/shape-specific and the upstream
  Claude Desktop build refactored the cowork platform-gate. (1) The minified function name
  drifted (`qEr` → `o3r`; not in the hardcoded list). (2) More fundamentally, the gate's CODE
  SHAPE changed: it no longer reads `process.platform` or compares `!=="darwin"`. Platform is
  now a hardcoded literal `const A="darwin"` and the function gates on `process.arch`,
  `co.files[...]`, macOS major version, and virtualization. The legacy regex keyed on the old
  `process.platform` / `!=="darwin"` structure, so it could not match the new gate.
- **Fix:** Update enable-cowork.py matchers only. Add a structure-anchored primary regex
  (`COWORK_GATE_RE`) keyed on the darwin-literal + `process.arch` header
  (`function (\w+)\(\)\{(?:var \w+;)?const \w+="darwin",\w+=process\.arch;`) so it survives
  name drift; brace-count the body to rewrite it to `return{status:"supported"}`. Keep the
  legacy regex as a second fallback for pre-refactor builds. Preserve the exit-code contract
  (0=patched, 2=already-applied, 1=not-found).
- **General lesson (recurring):** Patches against the minified Claude Desktop bundle must key
  on STABLE STRUCTURE, not minified identifier names — the minifier renames identifiers between
  builds. Same lesson as the Linux resource-path patch (regex over hardcoded var names). When a
  patcher breaks after a Claude Desktop update, first check whether the NAME drifted, then
  whether the CODE SHAPE the matcher relies on was refactored away.
- **Files:** `enable-cowork.py`; target bundle `macos-app-extracted/.vite/build/index.js`.
- **Verification signal:** `enable-cowork.py` prints `SUCCESS: Patched ... now returns
  {status:"supported"}`, rc=0 on first run and rc=2 (already patched) on re-run; `node --check`
  on the patched bundle reports SYNTAX OK; `install-macos.sh` completes end-to-end and the sealed
  bundle launches with Cowork enabled. Human-verified on macOS host 2026-06-24.
