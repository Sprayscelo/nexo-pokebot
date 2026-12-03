#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="${NEXO_DIR:-$HOME/nexo-pokebot}"
WAKE_LOCKED=0

cleanup() {
    if [ "$WAKE_LOCKED" -eq 1 ] && command -v termux-wake-unlock >/dev/null 2>&1; then
        termux-wake-unlock || true
    fi
}
trap cleanup EXIT INT TERM

if command -v termux-wake-lock >/dev/null 2>&1; then
    if termux-wake-lock; then
        WAKE_LOCKED=1
    fi
fi

exec node "$REPO_DIR/src/headless/mobile-daemon.mjs" "$@"
