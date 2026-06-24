#!/bin/bash
#
# Claude Desktop Cowork for macOS - Bundle-patching installer
#
# Usage: ./install-macos.sh [--force|--yes]
#
#   --force, --yes   Overwrite an existing ~/Applications/Claude.app without
#                    the interactive confirmation prompt.
#
# This script turns the official /Applications/Claude.app into a patched,
# signed, de-quarantined ~/Applications/Claude.app that runs Cowork with our
# JS stubs (no macOS VM / Swift addon). It NEVER writes to the official bundle.
#
# Pipeline (validated empirically by plan 01-01, GO verdict D-06.1):
#   1. ditto-copy /Applications/Claude.app -> ~/Applications/Claude.app  (D-01)
#   2. flipFuses(): disable EnableEmbeddedAsarIntegrityValidation + OnlyLoadAppFromAsar
#   3. asar extract -> macos-app-extracted/
#   4. bake the platform-branched stubs into the extracted tree
#   5. apply EXACTLY 2 of 4 patch categories (entry-point + stubs);
#      titlebar + resource-path are intentionally SKIPPED (INST-02)
#   6. asar pack -> repacked app.asar
#   7. recompute SHA256, write :ElectronAsarIntegrity:Resources/app.asar:hash
#   8. codesign --force --deep --sign -  (ad-hoc; preserves bundle identifier)
#   9. xattr -dr com.apple.quarantine
#
# This is a SEPARATE file from the Linux install.sh (D-04/D-05): it copies
# install.sh's scaffolding STYLE but shares NO code and does not source it.
# The Linux install.sh / launch.sh are never modified by this script.
#
# License: MIT
# Source: https://github.com/johnzfitch/claude-cowork-linux

set -euo pipefail

# ============================================================
# Configuration
# ============================================================

VERSION="1.0.0"
OFFICIAL_APP="/Applications/Claude.app"
COPY_APP="$HOME/Applications/Claude.app"
COPY_ASAR="$COPY_APP/Contents/Resources/app.asar"
COPY_INFO_PLIST="$COPY_APP/Contents/Info.plist"

# Fuse-flip target binary. Plan 01-01 confirmed Contents/MacOS/Claude carries
# the fuse wire (flip succeeded on the first attempt; no Framework-binary
# fallback was needed) — see scripts/macos-gate/README-FINDINGS.md Task 2 / A1.
COPY_MACOS_BINARY="$COPY_APP/Contents/MacOS/Claude"

INSTALL_FORCE=0

# Temp directory (cleaned up on exit)
WORK_DIR=$(mktemp -d)
cleanup() { rm -rf "$WORK_DIR" 2>/dev/null || true; }
trap cleanup EXIT INT TERM

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# ============================================================
# Utility Functions  (style copied from install.sh, NOT sourced — D-05)
# ============================================================

log_info() { echo -e "${BLUE}[INFO]${NC} $*"; }
log_success() { echo -e "${GREEN}[OK]${NC} $*"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*" >&2; }
die() { log_error "$@"; exit 1; }
command_exists() { command -v "$1" >/dev/null 2>&1; }

# Directory this script lives in (used to resolve stubs/, enable-cowork.py).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Extracted-asar working tree (gitignored; macOS-specific, distinct from the
# Linux linux-app-extracted/).
EXTRACT_DIR="$SCRIPT_DIR/macos-app-extracted"

# ============================================================
# Step 0: Preflight
# ============================================================

preflight() {
    log_info "Running preflight checks..."

    # macOS only — the whole pipeline uses macOS-built-ins (ditto, codesign,
    # PlistBuddy, xattr) and operates on a .app bundle.
    [[ "$(uname -s)" == "Darwin" ]] || die "install-macos.sh must run on macOS (darwin). Use install.sh on Linux."

    [[ $EUID -ne 0 ]] || die "Do not run as root."

    # Official bundle must exist; we copy FROM it and NEVER write TO it (D-01).
    [[ -d "$OFFICIAL_APP" ]] || die "Official $OFFICIAL_APP not found. Install Claude Desktop from claude.ai first."

    # Required macOS built-ins + tools.
    local missing=()
    for cmd in node ditto codesign xattr shasum; do
        command_exists "$cmd" || missing+=("$cmd")
    done
    [[ -x /usr/libexec/PlistBuddy ]] || missing+=("/usr/libexec/PlistBuddy")
    if [[ ${#missing[@]} -gt 0 ]]; then
        die "Missing required tools: ${missing[*]}"
    fi

    # asar: prefer the global binary, fall back to the project devDependency.
    if command_exists asar; then
        ASAR_CMD=(asar)
    elif [[ -f "$SCRIPT_DIR/node_modules/.bin/asar" ]]; then
        ASAR_CMD=("$SCRIPT_DIR/node_modules/.bin/asar")
    else
        die "@electron/asar not found. Run 'npm install' in $SCRIPT_DIR (it is a devDependency)."
    fi

    # @electron/fuses must be installed (added as a devDependency in plan 01-01).
    if ! node -e "require.resolve('@electron/fuses')" 2>/dev/null \
        && ! (cd "$SCRIPT_DIR" && node -e "require.resolve('@electron/fuses')" 2>/dev/null); then
        die "@electron/fuses not found. Run 'npm install' in $SCRIPT_DIR (it is a devDependency)."
    fi

    log_success "Preflight OK (macOS host, official bundle present, tools available)"
}

# ============================================================
# Step 1: ditto-copy the official bundle to ~/Applications
# ============================================================
#
# D-01 / Pitfall 1: NEVER write to /Applications/Claude.app. We operate ONLY on
# the ~/Applications copy. ~/Applications is user-writable so the App Management
# TCC gate (Pitfall 1) never fires. ditto preserves symlinks/xattrs/bundle
# structure so the later re-sign succeeds (A2).

copy_bundle() {
    log_info "Copying official bundle -> $COPY_APP (official bundle untouched)..."
    mkdir -p "$(dirname "$COPY_APP")"
    # Overwrite-safe: remove any prior copy first so ditto produces a clean tree.
    if [[ -d "$COPY_APP" ]]; then
        # WR-02: guard the destructive overwrite behind a confirmation that
        # --force/--yes bypasses. Previously --force was a dead variable and the
        # rm -rf ran unconditionally, so the advertised flag had no effect.
        if [[ $INSTALL_FORCE -ne 1 ]]; then
            log_warn "An existing patched bundle is present at $COPY_APP"
            read -r -p "Overwrite it? [y/N] " _reply
            case "$_reply" in
                [yY]|[yY][eE][sS]) ;;
                *) die "Aborted by user (pass --force to overwrite without prompting)" ;;
            esac
        fi
        rm -rf "$COPY_APP"
    fi
    # Argument array via the bash command itself (no string interpolation of
    # untrusted input); paths are fixed constants under $HOME / /Applications.
    ditto "$OFFICIAL_APP" "$COPY_APP" || die "ditto copy failed"
    [[ -d "$COPY_APP" ]] || die "Copy did not appear at $COPY_APP"
    log_success "Copied to $COPY_APP"
}

# ============================================================
# Step 2: flip the two Electron fuses on the copy (INST-01)
# ============================================================
#
# Disables EnableEmbeddedAsarIntegrityValidation (4) + OnlyLoadAppFromAsar (5)
# so the patched app.asar loads under the hardened runtime. flipFuses() is the
# first-party tool — we do NOT hand-edit the Mach-O fuse wire (Don't Hand-Roll).
# A small Node helper is invoked with argument arrays only.

flip_fuses() {
    log_info "Flipping Electron fuses on $COPY_MACOS_BINARY (INST-01)..."

    # The helper reads its target binary from argv[2]; enum names are resolved
    # from the installed @electron/fuses (2.1.2 confirmed by plan 01-01).
    node -e '
      const { flipFuses, FuseVersion, FuseV1Options } = require("@electron/fuses");
      const target = process.argv[1];
      flipFuses(target, {
        version: FuseVersion.V1,
        [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
        [FuseV1Options.OnlyLoadAppFromAsar]: false,
        resetAdHocDarwinSignature: true,
      }).then(() => {
        console.log("[fuses] disabled EnableEmbeddedAsarIntegrityValidation + OnlyLoadAppFromAsar on " + target);
      }).catch((err) => {
        console.error("[fuses] FAILED:", err && err.message ? err.message : err);
        process.exit(1);
      });
    ' "$COPY_MACOS_BINARY" || die "flipFuses failed on $COPY_MACOS_BINARY"

    log_success "Fuses flipped (both disabled)"
}

# ============================================================
# Step 3: extract the copy's app.asar -> macos-app-extracted/
# ============================================================
#
# Distinct dir from the Linux linux-app-extracted/; gitignored (see .gitignore).

extract_asar() {
    log_info "Extracting app.asar -> $EXTRACT_DIR ..."
    [[ -f "$COPY_ASAR" ]] || die "app.asar not found at $COPY_ASAR"
    # Fresh extract: remove any stale tree first.
    if [[ -d "$EXTRACT_DIR" ]]; then
        rm -rf "$EXTRACT_DIR"
    fi
    "${ASAR_CMD[@]}" extract "$COPY_ASAR" "$EXTRACT_DIR" || die "asar extract failed"
    [[ -d "$EXTRACT_DIR/.vite/build" ]] || die "Extracted tree missing .vite/build (unexpected asar layout)"
    log_success "Extracted to macos-app-extracted/"
}

# ============================================================
# Step 4: bake the platform-branched stubs into the extracted tree
# ============================================================
#
# Mirrors install.sh's stub-copy logic (install.sh:491-530). Bakes the
# plan-01-02 darwin-branched stubs (dirs.js, asar_adapter.js, sessions_api.js,
# frame-fix-wrapper.js) plus the Swift/native stubs and frame-fix entry. This
# is patch category 2 of 2 (stub replacement).

bake_stubs() {
    log_info "Baking stubs into the extracted tree (stub-replacement patch)..."

    local swift_src="$SCRIPT_DIR/stubs/@ant/claude-swift/js/index.js"
    local native_src="$SCRIPT_DIR/stubs/@ant/claude-native/index.js"
    [[ -f "$swift_src" ]] || die "Swift stub not found: $swift_src"
    [[ -f "$native_src" ]] || die "Native stub not found: $native_src"

    # WR-04: launch-macos.sh's drift_check greps the packed asar for this exact
    # marker to prove the stub survived the repack. If the Swift stub's load-time
    # log line is ever renamed, that drift check would cry-wolf on a perfectly
    # patched bundle. Assert the literal is present in the source here so the
    # marker and the source can never silently diverge (keep STUB_MARKER in sync
    # with launch-macos.sh).
    local stub_marker="[claude-swift-stub]"
    grep -qF "$stub_marker" "$swift_src" \
        || die "Swift stub source no longer emits the drift marker '$stub_marker' ($swift_src). Update STUB_MARKER in launch-macos.sh and this assertion together."

    mkdir -p "$EXTRACT_DIR/node_modules/@ant/claude-swift/js"
    mkdir -p "$EXTRACT_DIR/node_modules/@ant/claude-native"
    cp "$swift_src" "$EXTRACT_DIR/node_modules/@ant/claude-swift/js/index.js"
    cp "$native_src" "$EXTRACT_DIR/node_modules/@ant/claude-native/index.js"

    # frame-fix wrapper + entry (frame-fix-wrapper.js carries the plan-01-02
    # shouldRunLinuxCompensations() darwin gates).
    for f in frame-fix-wrapper.js frame-fix-entry.js; do
        [[ -f "$SCRIPT_DIR/stubs/frame-fix/$f" ]] || die "frame-fix stub not found: $f"
        cp "$SCRIPT_DIR/stubs/frame-fix/$f" "$EXTRACT_DIR/$f"
    done

    # cowork orchestration modules — includes the plan-01-02 platform-branched
    # dirs.js / asar_adapter.js / sessions_api.js.
    [[ -d "$SCRIPT_DIR/stubs/cowork" ]] || die "cowork stub dir not found: $SCRIPT_DIR/stubs/cowork"
    mkdir -p "$EXTRACT_DIR/cowork"
    cp -f "$SCRIPT_DIR"/stubs/cowork/*.js "$EXTRACT_DIR/cowork/"

    log_success "Stubs baked (swift, native, frame-fix, cowork/*.js)"
}

# ============================================================
# Step 5: apply EXACTLY 2 of 4 patch categories (INST-02)
# ============================================================
#
# APPLIED on macOS:
#   (a) entry-point redirect  -> package.json "main" = frame-fix-entry.js
#   (b) stub replacement      -> done in bake_stubs() above
#
# SKIPPED on macOS (INST-02): the titlebar patch and the resource-path patch.
# Plan 01-01 / STACK.md verified neither target string exists in the macOS
# index.pre.js, and macOS uses native Cocoa window chrome + an in-asar resources
# tree, so the Linux-only sed rewrites (install.sh:609-626) do not apply here.
# They are intentionally NOT present in this script — see the SKIPPED notes.

apply_patches() {
    log_info "Applying patches (entry-point redirect; INST-02 — 2 of 4 categories)..."

    # (a) Entry-point redirect: same transform as install.sh:601-606, but on the
    #     macOS-extracted package.json.
    local pkg_json="$EXTRACT_DIR/package.json"
    [[ -f "$pkg_json" ]] || die "package.json not found at $pkg_json"
    if grep -q '"main":.*index\.pre\.js"' "$pkg_json"; then
        log_info "  entry-point: main -> frame-fix-entry.js"
        # macOS sed needs an explicit backup suffix arg with -i; use '' for none.
        sed -i '' 's|"main":.*"\.vite/build/index\.pre\.js"|"main": "frame-fix-entry.js"|' "$pkg_json"
    else
        log_info "  entry-point: index.pre.js pattern absent — assuming already redirected"
    fi
    # IN-04: verify the post-condition rather than treating "pattern absent"
    # identically to "already redirected." If the macOS package.json schema
    # changes and the "main" key stops matching, the wrapper would never load and
    # the bundle would silently fail to launch — fail loudly here instead.
    grep -q 'frame-fix-entry.js' "$pkg_json" \
        || die "entry-point redirect did not take effect: \"main\" in $pkg_json does not point at frame-fix-entry.js. The macOS package.json schema may have changed — update the sed pattern in apply_patches() before sealing."

    # enable-cowork.py: plan 01-01 confirmed it MATCHES/PATCHES the macOS build
    # (gate fn minified to qEr(); regex fallback matched). Keep the step live.
    local index_js="$EXTRACT_DIR/.vite/build/index.js"
    local patch_script="$SCRIPT_DIR/enable-cowork.py"
    if [[ -f "$patch_script" && -f "$index_js" ]]; then
        log_info "  cowork gate: running enable-cowork.py (01-01: patches on macOS, not a no-op)"
        if python3 "$patch_script" "$index_js"; then
            log_success "  cowork gate patched"
        else
            rc=$?
            # exit 2 = already applied (idempotent re-run, OK); anything else =
            # gate pattern missing (minified fn name drifted). Sealing a bundle
            # whose Cowork gate was never flipped ships a signed app where Cowork
            # silently does not work — refuse rather than warn-and-continue (CR-02).
            if [[ $rc -eq 2 ]]; then
                log_info "  cowork gate already applied — continuing"
            else
                die "enable-cowork.py failed to match the gate function (rc=$rc). The minified function name likely drifted on a Claude Desktop update — re-verify the regex in enable-cowork.py before sealing a bundle."
            fi
        fi
    else
        log_warn "  enable-cowork.py or index.js not found — skipping cowork gate patch"
    fi

    # (b) stub replacement already applied in bake_stubs().

    # SKIPPED — titlebar patch (install.sh:609-613): NOT applied on macOS (INST-02).
    #   macOS keeps its native titlebar; the titleBarOverlay/trafficLightPosition
    #   strings are not present in the macOS index.pre.js.
    # SKIPPED — resource-path patch (install.sh:619-626): NOT applied on macOS
    #   (INST-02). process.resourcesPath resolves correctly inside the signed
    #   .app on macOS; the Linux system-electron rewrite does not apply.

    log_success "Patches applied (entry-point + stubs); titlebar + resource-path SKIPPED per INST-02"
}

# ============================================================
# Step 6: repack the extracted tree back into app.asar
# ============================================================

repack_asar() {
    log_info "Repacking app.asar from macos-app-extracted/ ..."
    "${ASAR_CMD[@]}" pack "$EXTRACT_DIR" "$COPY_ASAR" || die "asar pack failed"
    [[ -f "$COPY_ASAR" ]] || die "Repacked app.asar missing at $COPY_ASAR"
    log_success "Repacked $COPY_ASAR"
}

# ============================================================
# Step 7-9: SEAL the bundle  (Pitfall 2 — run after EVERY repack)
# ============================================================
#
# These three steps form one indivisible sealing unit and MUST run immediately
# after any asar repack (Step 6). Skipping any one of them produces a Gatekeeper
# "Claude is damaged" dialog or an integrity-check launch crash:
#
#   Step 7  recompute SHA256(app.asar) -> Info.plist ElectronAsarIntegrity hash
#           (INST-03; required because the repack changed the asar bytes)
#   Step 8  codesign --force --deep --sign -   (INST-04; ad-hoc, PRESERVES the
#           bundle identifier so the Keychain safeStorage OAuth entry still
#           resolves — Pitfall 12) then --verify --deep --strict
#   Step 9  xattr -dr com.apple.quarantine     (INST-05)
#
# Keeping all three inside one function makes the "after every repack" invariant
# structural: repack_asar() is always followed by seal_bundle().

seal_bundle() {
    log_info "Sealing bundle (hash -> re-sign -> de-quarantine; after every repack — Pitfall 2)..."

    # --- Step 7: Info.plist integrity hash (INST-03) ---
    local hash
    hash=$(shasum -a 256 "$COPY_ASAR" | awk '{print $1}')
    [[ -n "$hash" ]] || die "Failed to compute SHA256 of $COPY_ASAR"
    log_info "  app.asar sha256: $hash"
    # PlistBuddy handles the slash-containing nested key and binary plists safely
    # (A3 — keypath :ElectronAsarIntegrity:Resources/app.asar:hash). We do NOT
    # hand-edit the (possibly binary) plist with sed.
    /usr/libexec/PlistBuddy \
        -c "Set :ElectronAsarIntegrity:Resources/app.asar:hash $hash" \
        "$COPY_INFO_PLIST" \
        || die "PlistBuddy failed to set ElectronAsarIntegrity hash"
    log_success "  Info.plist ElectronAsarIntegrity hash updated (INST-03)"

    # --- Step 8: ad-hoc re-sign, preserving identifier (INST-04, Pitfall 12) ---
    # Capture the official bundle's identifier first so we can assert it is
    # unchanged after the ad-hoc sign.
    # WR-03: under `set -o pipefail`, a non-zero codesign in this pipeline would
    # abort the whole script with an opaque exit instead of the intended
    # "couldn't read identifier" diagnostic. Capture with `|| true`, then treat a
    # missing official identifier as FATAL — the whole point is to assert the
    # copy's identifier is unchanged, so a silently-empty value must not let the
    # Pitfall-12 check be skipped (line below previously only fired when non-empty).
    local official_id
    official_id=$(codesign -dv "$OFFICIAL_APP" 2>&1 | sed -n 's/^Identifier=//p' || true)
    [[ -n "$official_id" ]] || die "Could not read official bundle identifier from $OFFICIAL_APP — refusing to seal (Pitfall 12 identifier check would be skipped)"
    log_info "  ad-hoc re-sign (codesign --force --deep --sign -)"
    codesign --force --deep --sign - "$COPY_APP" || die "codesign re-sign failed"
    codesign --verify --deep --strict "$COPY_APP" || die "codesign --verify --deep --strict failed (bundle invalid)"
    local copy_id
    copy_id=$(codesign -dv "$COPY_APP" 2>&1 | sed -n 's/^Identifier=//p' || true)
    [[ -n "$copy_id" ]] || die "Could not read re-signed bundle identifier from $COPY_APP — refusing to seal (Pitfall 12 identifier check would be skipped)"
    if [[ "$copy_id" != "$official_id" ]]; then
        die "Bundle identifier changed during re-sign ($official_id -> $copy_id) — Keychain OAuth would break (Pitfall 12)"
    fi
    log_success "  re-signed; identifier preserved ($copy_id) (INST-04, Pitfall 12)"

    # --- Step 9: strip quarantine (INST-05) ---
    log_info "  xattr -dr com.apple.quarantine"
    xattr -dr com.apple.quarantine "$COPY_APP" || die "xattr de-quarantine failed"
    # Verify no quarantine attr remains anywhere in the bundle.
    if xattr -r "$COPY_APP" 2>/dev/null | grep -q "com.apple.quarantine"; then
        die "com.apple.quarantine still present after xattr -dr"
    fi
    log_success "  com.apple.quarantine removed (INST-05)"

    log_success "Bundle sealed"
}

# ============================================================
# Main
# ============================================================

main() {
    for arg in "$@"; do
        case "$arg" in
            --force|--yes) INSTALL_FORCE=1 ;;
            *) die "Unexpected argument: $arg" ;;
        esac
    done

    echo ""
    echo "=========================================="
    echo " Claude Cowork for macOS - Installer"
    echo " Version: $VERSION"
    echo "=========================================="
    echo ""

    preflight
    echo ""

    copy_bundle
    echo ""

    flip_fuses
    echo ""

    extract_asar
    echo ""

    bake_stubs
    echo ""

    apply_patches
    echo ""

    # repack + seal are a unit: every repack MUST be followed by the seal
    # (hash -> re-sign -> de-quarantine) or Gatekeeper rejects the bundle.
    repack_asar
    seal_bundle
    echo ""

    echo "=========================================="
    echo -e "${GREEN} macOS install complete!${NC}"
    echo "=========================================="
    echo ""
    echo "Patched bundle: $COPY_APP"
    echo "  (the official $OFFICIAL_APP was never modified — D-01)"
    echo ""
    echo "Launch it with: open -a \"$COPY_APP\""
    echo ""
}

main "$@"
