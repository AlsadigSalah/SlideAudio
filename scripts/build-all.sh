#!/usr/bin/env bash
# Builds the command-line tool for every supported system into ./dist
# Needs only Go 1.21 or newer. Run from anywhere:  bash scripts/build-all.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
for target in "linux amd64" "linux arm64" "darwin amd64" "darwin arm64" "windows amd64" "windows arm64"; do
  read -r os arch <<<"$target"
  ext=""
  [ "$os" = "windows" ] && ext=".exe"
  echo "building $os/$arch"
  CGO_ENABLED=0 GOOS="$os" GOARCH="$arch" go build -trimpath -ldflags "-s -w" -o "dist/slideaudio-$os-$arch$ext" ./cmd/slideaudio
done
ls -l dist
