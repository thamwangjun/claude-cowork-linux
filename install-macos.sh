#!/bin/bash
#
# Claude Desktop Cowork for macOS - Bundle-patching installer
#
# Usage: ./install-macos.sh [--force]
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
}

main "$@"
