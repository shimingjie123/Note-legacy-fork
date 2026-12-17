#!/usr/bin/env bash
set -euo pipefail

INSTALL_APP=0
for arg in "$@"; do
  case "$arg" in
    --install)
      INSTALL_APP=1
      ;;
    *)
      printf 'usage: %s [--install]\n' "$0" >&2
      exit 2
      ;;
  esac
done

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"
if [[ "$(uname -s)" != "Darwin" ]]; then
  printf '%s\n' 'On Windows use scripts/build-windows.ps1 for the desktop installer, CLI, and matching PDFium resources.' >&2
  exit 2
fi

python3 scripts/extract-drawio-webapp.py
cargo build --locked --release -p note-cli
npx tauri build --bundles app
bundle=""
for name in "Note.app" "Note.app"; do
  candidate="$project_root/target/release/bundle/macos/$name"
  if [[ -d "$candidate/Contents/MacOS" ]]; then
    bundle="$candidate"
    break
  fi
done
[[ -n "$bundle" ]] || { printf '%s\n' 'Expected Note.app or Note.app bundle is missing.' >&2; exit 1; }
install -m 755 "$project_root/target/release/note" "$bundle/Contents/MacOS/note"
codesign --force --deep --sign - "$bundle"
codesign --verify --deep --strict "$bundle"

if [[ "$INSTALL_APP" -eq 1 ]]; then
  dest="/Applications/Note.app"
  stage="$(mktemp -d -t note-install)"
  cleanup() { rm -rf "$stage"; }
  trap cleanup EXIT
  ditto "$bundle" "$stage/Note.app"
  if [[ -e "$dest" ]]; then
    mv "$dest" "$stage/Note.old.app"
  fi
  if ! mv "$stage/Note.app" "$dest"; then
    if [[ -e "$stage/Note.old.app" ]]; then
      mv "$stage/Note.old.app" "$dest"
    fi
    exit 1
  fi
  mkdir -p "$HOME/.local/bin"
  ln -sfn "$dest/Contents/MacOS/note" "$HOME/.local/bin/note"
  touch "$dest"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$dest"
  codesign --verify --deep --strict "$dest"
  printf '%s\n' "$dest"
else
  printf '%s\n' "$bundle"
fi
