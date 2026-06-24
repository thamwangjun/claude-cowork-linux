#!/bin/bash
#
# Claude Desktop Cowork for macOS - Flag-free launcher + patch-drift warning
#
# Usage: ./launch-macos.sh [--electron]
#
# Launches the patched ~/Applications/Claude.app produced by install-macos.sh.
# Normal launch is via Spotlight / Dock / `open -a` (D-02) — this script exists
# primarily for the dev/test loop and the D-08 patch-drift check.
#
# CRITICAL (INST-06, Pitfall 14): this launcher passes NONE of the Linux launch
# flags. macOS uses the Keychain natively and Cocoa window chrome, so the
# password-store flag (which breaks safeStorage Keychain), the global-shortcuts
# portal feature flag, the X11/Wayland WM class flag, and the Ozone/Wayland
# platform-hint flags MUST all be absent, and no Wayland/Ozone env vars exported.
#
# D-08 drift warning: before launching, verify the patched bundle still has a
# valid ad-hoc signature AND our stubs baked into its app.asar. If either check
# fails (e.g. Squirrel updated the official /Applications copy and left ours
# stale — D-09), print a loud "patches missing — re-run install-macos.sh" warning,
# then launch ANYWAY (warn, never block).
#
# This is a SEPARATE file from the Linux launch.sh (D-04/D-05): it copies
# launch.sh's scaffolding STYLE but shares NO code and does not source it.
# The Linux install.sh / launch.sh are never modified by this script. The
# Squirrel auto-updater is NOT disabled or modified (D-09).
#
# License: MIT
# Source: https://github.com/johnzfitch/claude-cowork-linux

set -euo pipefail

# ============================================================
# Configuration
# ============================================================

# Directory this script lives in (used to resolve the asar tool / stubs).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

COPY_APP="$HOME/Applications/Claude.app"
COPY_ASAR="$COPY_APP/Contents/Resources/app.asar"
COPY_MACOS_BINARY="$COPY_APP/Contents/MacOS/Claude"

# Stub marker baked into the repacked asar by install-macos.sh (bake_stubs()):
# the Swift stub logs this distinctive string at module load. Its presence in
# the packed asar proves our stub replacement survived the latest repack.
# WR-04: install-macos.sh bake_stubs() asserts this same literal is present in
# the Swift stub source, so a rename can never make this drift check cry-wolf.
# Keep this value in sync with that assertion.
STUB_MARKER="[claude-swift-stub]"

# Launch mode: default uses `open -a` (D-02). --electron invokes the bundled
# Electron binary directly for the dev loop.
LAUNCH_MODE="open"

# Colors (style copied from install.sh / install-macos.sh, NOT sourced — D-05)
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# ============================================================
# Utility Functions  (style copied from launch.sh, NOT sourced — D-05)
# ============================================================

log_info() { echo -e "${BLUE}[INFO]${NC} $*"; }
log_success() { echo -e "${GREEN}[OK]${NC} $*"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*" >&2; }
die() { log_error "$@"; exit 1; }
command_exists() { command -v "$1" >/dev/null 2>&1; }

# ============================================================
# Step 0: argument parsing + preflight
# ============================================================

parse_args() {
    for arg in "$@"; do
        case "$arg" in
            --electron) LAUNCH_MODE="electron" ;;
            --open) LAUNCH_MODE="open" ;;
            *) die "Unexpected argument: $arg (use --electron for the dev loop, or no args for open -a)" ;;
        esac
    done
}

preflight() {
    # macOS only — `open -a`, codesign, and the bundle layout are macOS-specific.
    [[ "$(uname -s)" == "Darwin" ]] || die "launch-macos.sh must run on macOS (darwin). Use launch.sh on Linux."

    # The patched bundle must exist; if not, the user has not run install-macos.sh.
    [[ -d "$COPY_APP" ]] || die "Patched bundle not found at $COPY_APP. Run ./install-macos.sh first."
}

# Resolve the asar tool the same way install-macos.sh does: prefer a global
# binary, fall back to the project devDependency. Used for the stub-marker check.
resolve_asar() {
    if command_exists asar; then
        ASAR_CMD=(asar)
    elif [[ -x "$SCRIPT_DIR/node_modules/.bin/asar" ]]; then
        ASAR_CMD=("$SCRIPT_DIR/node_modules/.bin/asar")
    else
        ASAR_CMD=()
    fi
}

# ============================================================
# D-08: patch-drift check (warn, never block)
# ============================================================
#
# Two cheap checks against the patched ~/Applications copy:
#   (a) codesign --verify --deep --strict — the ad-hoc signature is still valid.
#   (b) the stub marker is present in the repacked app.asar — our stubs survived.
# If EITHER fails, the bundle is likely stale (Squirrel updated the official
# /Applications copy out-of-band and left ours behind — D-09). Print a loud
# warning telling the user to re-run install-macos.sh, then launch ANYWAY.

drift_check() {
    local drift=0

    # (a) signature validity. Argument array; no string interpolation.
    if codesign --verify --deep --strict "$COPY_APP" >/dev/null 2>&1; then
        log_success "drift check: ad-hoc signature valid"
    else
        drift=1
        log_warn "drift check: codesign --verify --deep --strict FAILED on $COPY_APP"
    fi

    # (b) stub marker present in the repacked asar. The marker is the distinctive
    # string our swift stub logs at module load; install-macos.sh bakes that stub
    # into the archive, so its presence proves the stub replacement survived the
    # latest repack. asar stores file contents concatenated, so a binary grep of
    # the packed asar finds the marker verbatim without extracting anything (no
    # temp files, no side effects). When the asar tool is available we ALSO assert
    # the stub path is structurally listed in the archive for a stronger signal.
    local stub_path="node_modules/@ant/claude-swift/js/index.js"
    local marker_found=0
    if [[ -f "$COPY_ASAR" ]] && grep -qaF "$STUB_MARKER" "$COPY_ASAR"; then
        marker_found=1
        if [[ ${#ASAR_CMD[@]} -gt 0 ]] \
            && ! "${ASAR_CMD[@]}" list "$COPY_ASAR" 2>/dev/null | grep -qF "$stub_path"; then
            # Marker bytes present but the stub path is not listed — treat as drift.
            marker_found=0
        fi
    fi

    if [[ "$marker_found" -eq 1 ]]; then
        log_success "drift check: stub marker present in app.asar (patches intact)"
    else
        drift=1
        log_warn "drift check: stub marker '$STUB_MARKER' NOT found in $COPY_ASAR"
    fi

    if [[ "$drift" -ne 0 ]]; then
        echo ""
        log_warn "=========================================================================="
        log_warn " WARNING: patches missing or signature invalid — re-run ./install-macos.sh"
        log_warn "          The Squirrel auto-updater may have updated the official"
        log_warn "          /Applications/Claude.app and left this patched copy stale (D-09)."
        log_warn "          Launching anyway; Cowork may not work until you re-run install-macos.sh."
        log_warn "=========================================================================="
        echo ""
    fi

    # D-08: warn-then-launch. NEVER exit non-zero on drift.
    return 0
}

# ============================================================
# Launch
# ============================================================
#
# No Linux flags (INST-06, Pitfall 14): no password-store flag, no Wayland/Ozone
# platform hints, no WM class flag, no global-shortcuts portal feature flag, and
# no Wayland/Ozone env exports.

launch_open() {
    log_info "Launching via open -a (D-02 — Spotlight/Dock use the same path)..."
    # Argument array; fixed-constant path under $HOME.
    open -a "$COPY_APP"
    log_success "Launched $COPY_APP"
}

launch_electron() {
    log_info "Launching the bundled Electron binary directly (dev loop)..."
    [[ -x "$COPY_MACOS_BINARY" ]] || die "Bundled binary not found/executable: $COPY_MACOS_BINARY"
    # Direct invocation of the patched bundle's own binary — still zero Linux
    # flags. Detach so the terminal returns.
    "$COPY_MACOS_BINARY" &
    # WR-05: capture the PID BEFORE disown removes the job from the table, so the
    # reported PID is never stale/empty even if disown moves later.
    local pid=$!
    disown
    # WR-05: short liveness poll — a damaged bundle can die immediately on spawn;
    # without this the script would print "Launched" regardless. `kill -0`
    # probes liveness without sending a signal.
    sleep 1
    if ! kill -0 "$pid" 2>/dev/null; then
        die "Bundled binary exited immediately (PID $pid) — the copy at $COPY_APP may be damaged; re-run install-macos.sh"
    fi
    log_success "Launched $COPY_MACOS_BINARY (PID $pid)"
}

# ============================================================
# Main
# ============================================================

main() {
    parse_args "$@"

    echo ""
    echo "=========================================="
    echo " Claude Cowork for macOS - Launcher"
    echo "=========================================="
    echo ""

    preflight
    resolve_asar
    drift_check

    if [[ "$LAUNCH_MODE" == "electron" ]]; then
        launch_electron
    else
        launch_open
    fi
}

main "$@"
