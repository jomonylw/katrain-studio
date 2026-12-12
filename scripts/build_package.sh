#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENV_DIR="${UV_PROJECT_ENVIRONMENT:-/tmp/katrain-venv}"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-/tmp/katrain-tauri-target}"
export PATH="$HOME/.cargo/bin:$PATH"

echo "==> [1/4] Building Python headless Sidecar (PyInstaller)..."
mkdir -p "$ROOT_DIR/src-tauri/binaries"
if [ -d "$VENV_DIR" ] && [ ! -f "$VENV_DIR/pyvenv.cfg" ]; then
  echo "ERROR: $VENV_DIR exists but pyvenv.cfg is missing (corrupted venv). Remove $VENV_DIR and retry."
  exit 1
fi
UV_PROJECT_ENVIRONMENT="$VENV_DIR" uv run python -c "import os, sys, pysgf, websockets, PyInstaller.__main__; assert os.path.realpath(sys.prefix) == os.path.realpath('$VENV_DIR'), f'Wrong Python env: {sys.prefix}'"
UV_PROJECT_ENVIRONMENT="$VENV_DIR" uv run pyinstaller \
  --noconfirm \
  --clean \
  --distpath "$ROOT_DIR/src-tauri/binaries" \
  --workpath /tmp/katrain-pyinstaller-build \
  "$ROOT_DIR/spec/katrain_server.spec"

echo "==> [1b/4] Smoke-testing built sidecar binary..."
SIDECAR_BIN="$(ls "$ROOT_DIR/src-tauri/binaries"/katrain-server-* | head -n 1)"
"$SIDECAR_BIN" --help >/dev/null

echo "==> [2/4] Building React frontend (Vite + TypeScript)..."
cd "$ROOT_DIR/frontend"
pnpm build

echo "==> [3/4] Cleaning AppleDouble ._ metadata files..."
# Resources are copied from exFAT/external volumes, so ._ files appear in sources too.
# They must be gone before bundling: codesign seals them into the .app, while hdiutil
# drops them from the DMG, which leaves "a sealed resource is missing" on the shipped app.
find "$ROOT_DIR/src-tauri" \
     "$ROOT_DIR/frontend/dist" \
     "$ROOT_DIR/frontend/public" \
     "$ROOT_DIR/katrain/KataGo" \
     -name '._*' -delete 2>/dev/null || true

echo "==> [4/4] Building Tauri 2 desktop bundle..."
if ! command -v cargo >/dev/null 2>&1; then
  echo "ERROR: cargo/rustc not found. Install Rust first:"
  echo "  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
  exit 1
fi

cd "$ROOT_DIR/src-tauri"
rm -rf "$CARGO_TARGET_DIR/release/katrain-server" "$CARGO_TARGET_DIR/release/bundle"
# Only bundle the .app here; the DMG is created below with hdiutil so a busy/stale
# mounted image cannot break the build.
"$ROOT_DIR/frontend/node_modules/.bin/tauri" build --bundles app

mkdir -p "$ROOT_DIR/dist"
rm -rf "$ROOT_DIR/dist/KaTrain Studio.app" "$ROOT_DIR/dist/"*.dmg
if [ -d "$CARGO_TARGET_DIR/release/bundle/macos/KaTrain Studio.app" ]; then
  APP_BUNDLE="$CARGO_TARGET_DIR/release/bundle/macos/KaTrain Studio.app"
  # Belt and braces: never sign a bundle that still carries ._ files.
  find "$APP_BUNDLE" -name '._*' -delete 2>/dev/null || true
  codesign --force --deep --sign - "$APP_BUNDLE"
  codesign --verify --deep --strict "$APP_BUNDLE"
  DMG_STAGE="/tmp/katrain-dmg-stage"
  rm -rf "$DMG_STAGE"
  mkdir -p "$DMG_STAGE"
  cp -R "$APP_BUNDLE" "$DMG_STAGE/"
  ln -s /Applications "$DMG_STAGE/Applications"
  hdiutil create -volname "KaTrain Studio 1.20.0" \
    -srcfolder "$DMG_STAGE" \
    -ov \
    -format UDZO \
    "$ROOT_DIR/dist/KaTrain Studio_1.20.0_aarch64.dmg"
  rm -rf "$DMG_STAGE"
  cp -R "$APP_BUNDLE" "$ROOT_DIR/dist/" 2>/dev/null || true
  echo "==> Bundle artifacts copied to: $ROOT_DIR/dist/"
fi
