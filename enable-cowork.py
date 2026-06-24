#!/usr/bin/env python3
"""
Patch Claude Desktop to enable Cowork (yukonSilver) on Linux.

The bundled app gates Cowork support in a platform-gate function whose minified
name changes per build (wj -> xPt -> o3r) AND whose code shape has drifted: older
builds read process.platform and compared !=="darwin"; the current build hardcodes
the platform as a literal (const A="darwin") and gates on process.arch, the cowork
bundle file map, the macOS version, and virtualization. This patch finds the
function by its characteristic structure — not its name — and replaces it to
unconditionally return {status:"supported"}.

Usage:
    python3 enable-cowork.py <path-to-index.js>

Example:
    python3 enable-cowork.py linux-app-extracted/.vite/build/index.js
"""

import sys
import re

# Known exact patterns per version (tried first for speed)
KNOWN_PATTERNS = [
    # current build — function o3r(): platform is now a hardcoded literal
    # (const A="darwin"), gate begins with an arch check on process.arch.
    ('function o3r(){var t;const A="darwin",e=process.arch;',
     'o3r'),
    # v1.1.3963 — function xPt()
    ('function xPt(){const t=process.platform;if(t!=="darwin"&&t!=="win32")return{status:"unsupported"',
     'xPt'),
    # Older builds — function wj()
    ('function wj(){return process.platform!=="darwin"?{status:"unsupported",reason:"Darwin only"}',
     'wj'),
]

# Primary regex fallback (current bundle shape): the cowork gate no longer reads
# process.platform. Its platform is a hardcoded literal `const <id>="darwin"`
# immediately followed by `<id>=process.arch`, and it gates on
# unsupportedCode:"unsupported_architecture". Anchor ONLY on this distinctive
# header — find_function_bounds() then bounds the full body by brace counting.
# This keys on stable STRUCTURE (the darwin-literal + process.arch shape), not on
# the minified name, so it survives identifier drift between builds. Verified to
# match exactly one function (the cowork gate) against the current macOS bundle.
COWORK_GATE_RE = re.compile(
    r'function (\w+)\(\)\{(?:var \w+;)?const \w+="darwin",\w+=process\.arch;'
)

# Legacy regex fallback (older bundle shape): a function whose body starts with a
# process.platform check and returns {status:"unsupported"} for non-darwin. Kept
# so this patch still works against pre-refactor builds.
PLATFORM_GATE_RE = re.compile(
    r'function (\w+)\(\)\{'
    r'(?:const \w+=process\.platform;)?'
    r'(?:return )?'
    r'(?:if\(\w+!=="darwin"|\w+!=="darwin"\?)'
    r'[^}]*status:"unsupported"'
)


def find_function_bounds(content, start):
    """Find the end of a function starting at `start` by counting braces."""
    depth = 0
    i = start
    while i < len(content):
        if content[i] == '{':
            depth += 1
        elif content[i] == '}':
            depth -= 1
            if depth == 0:
                return content[start:i+1]
        i += 1
    return None


PATCH_MARKER = '/*cowork-patched*/'


# Sentinel returned by patch_file() to signal an idempotent re-run where the
# patch marker is already present. The caller maps this to exit code 2 so an
# installer can distinguish "already applied" (safe) from "pattern not found"
# (real failure — refuse to seal the bundle). See install-macos.sh CR-02.
ALREADY_APPLIED = 'already-applied'


def patch_file(filepath):
    with open(filepath, 'r') as f:
        content = f.read()

    # Check if already patched via marker
    if PATCH_MARKER in content:
        print(f"Already patched: {filepath}")
        return ALREADY_APPLIED

    # Try known exact patterns first
    func_name = None
    func_full = None
    for prefix, name in KNOWN_PATTERNS:
        if prefix in content:
            idx = content.find(prefix)
            func_full = find_function_bounds(content, idx)
            if func_full:
                func_name = name
                break

    # Regex fallback for unknown minified names. Try the current bundle shape
    # (darwin-literal + process.arch header) first, then the legacy
    # process.platform shape. Both anchor on structure, not on the minified name.
    if not func_name:
        match = COWORK_GATE_RE.search(content) or PLATFORM_GATE_RE.search(content)
        if match:
            func_name = match.group(1)
            func_full = find_function_bounds(content, match.start())

    if not func_name or not func_full:
        print(f"ERROR: Platform-gate function not found in {filepath}")
        print("  Searched for known patterns (o3r, xPt, wj) and regex fallbacks")
        print("  (current darwin-literal/process.arch shape and legacy process.platform shape).")
        print("  The gate's minified name or code shape may have changed — inspect index.js for")
        print("  the cowork support function returning {status:\"unsupported\"} with")
        print("  unsupportedCode:\"unsupported_architecture\".")
        return False

    new_code = f'function {func_name}(){{return{{status:"supported"}}}}{PATCH_MARKER}'
    content = content.replace(func_full, new_code, 1)

    with open(filepath, 'w') as f:
        f.write(content)

    print(f"SUCCESS: Patched {filepath}")
    print(f"  {func_name}() now returns {{status:\"supported\"}} unconditionally")
    return True

HOST_PLATFORM_THROW_RE = re.compile(
    r'throw new Error\([^)]*Unsupported platform[^)]*\)'
)


def patch_host_platform(filepath):
    """Patch getHostPlatform() to return 'darwin-x64' instead of throwing on Linux.

    The minified getHostPlatform() method only handles darwin and win32,
    throwing Error('Unsupported platform: ...') for anything else.
    Replace the throw with return"darwin-x64" so session init succeeds.
    """
    with open(filepath, 'r') as f:
        content = f.read()

    match = HOST_PLATFORM_THROW_RE.search(content)
    if not match:
        print(f"  getHostPlatform(): no throw found (already patched or not present)")
        return True

    content = HOST_PLATFORM_THROW_RE.sub('return"darwin-x64"', content)

    with open(filepath, 'w') as f:
        f.write(content)

    print(f"  getHostPlatform() patched: throw replaced with return\"darwin-x64\"")
    return True


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)

    result = patch_file(sys.argv[1])
    if result == ALREADY_APPLIED:
        # Idempotent re-run: marker present, nothing to do. The host-platform
        # patch is also idempotent (returns True when no throw is found).
        patch_host_platform(sys.argv[1])
        sys.exit(2)
    if result:
        patch_host_platform(sys.argv[1])
        sys.exit(0)
    # Pattern not found — the minified gate function name likely drifted.
    sys.exit(1)
