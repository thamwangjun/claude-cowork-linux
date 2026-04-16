# Phase 1: Install & Foundation - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions captured in CONTEXT.md — this log preserves the discussion.

**Date:** 2026-04-16
**Phase:** 01-install-foundation
**Mode:** discuss
**Areas discussed:** macOS session directory name, Launch script design, frame-fix-wrapper guards, sessions_api.js /proc/self/fd

## Gray Areas Discussed

### macOS Session Directory Name
| Area | Options Presented | User Choice |
|------|-------------------|-------------|
| Session dir name (PATH-03) | Hardcode best-guess `LocalAgentModeSessions` vs runtime scan | Hardcode `LocalAgentModeSessions` |

**Context:** `asar_adapter.js` already has the macOS→Linux alias from `LocalAgentModeSessions` → `local-agent-mode-sessions`. Using the same name as the known alias source is the natural choice.

### Launch Script Design
| Area | Options Presented | User Choice |
|------|-------------------|-------------|
| INST-06 | Separate `launch-macos.sh` vs platform-branch `launch.sh` | Separate `launch-macos.sh` |

**Context:** Mirrors the `install-macos.sh` / `install.sh` separation pattern. Clean, no Linux regression risk.

### frame-fix-wrapper Guards
| Area | Options Presented | User Choice |
|------|-------------------|-------------|
| PLAT-01 | Guard everything vs keep VM bundle markers on macOS | Keep VM bundle markers; guard TMPDIR/disclaimer/graceful-quit/shortcut |

**Context:** VM bundle markers prevent macOS asar from attempting a real VM download. TMPDIR fix (EXDEV), disclaimer binary (exists in real Claude.app), graceful-quit (macOS handles natively), and shortcut default (Alt+Space is fine on macOS) all guarded behind `REAL_PLATFORM === 'linux'`.

### sessions_api.js /proc/self/fd
| Area | Options Presented | User Choice |
|------|-------------------|-------------|
| PLAT-04 | Use `/dev/fd/{fd}` on macOS vs skip FD validation | Use `/dev/fd/{fd}` |

**Context:** macOS has `/dev/fd/` as the direct equivalent of Linux `/proc/self/fd/`. One-line conditional preserves FD bounds checking on macOS.

## Corrections Made

No corrections — all recommended options accepted.

## Auto-Resolved

None — interactive mode.
