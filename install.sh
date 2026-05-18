#!/usr/bin/env bash
set -euo pipefail

REPO="thevibeworks/amux"
BRANCH="main"
INSTALL_DIR="${AMUX_INSTALL_DIR:-$HOME/.local/share/amux}"
BIN_DIR="${AMUX_BIN_DIR:-$HOME/.local/bin}"

err() { echo "amux: error: $*" >&2; exit 1; }

command -v bun >/dev/null 2>&1 || err "bun is required (https://bun.sh)"
command -v tmux >/dev/null 2>&1 || err "tmux is required"

echo "Installing amux to $INSTALL_DIR..."

if [ -d "$INSTALL_DIR/.git" ]; then
  git -C "$INSTALL_DIR" pull --ff-only
else
  rm -rf "$INSTALL_DIR"
  git clone --depth 1 -b "$BRANCH" "https://github.com/$REPO.git" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"
bun install --frozen-lockfile 2>/dev/null || bun install

mkdir -p "$BIN_DIR"
ln -sf "$INSTALL_DIR/amux.ts" "$BIN_DIR/amux"
chmod +x "$BIN_DIR/amux"

if ! echo "$PATH" | tr ':' '\n' | grep -qx "$BIN_DIR"; then
  echo ""
  echo "Add $BIN_DIR to your PATH:"
  echo "  export PATH=\"$BIN_DIR:\$PATH\""
  echo ""
fi

echo "Done. Run 'amux --help' to get started."
echo "First time with Claude? Run 'amux hook install' to set up the completion hook."
