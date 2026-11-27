#!/usr/bin/env bash
# Builds a store-ready zip of the extension.
#
# Usage: scripts/package.sh [chrome|firefox]   (default: chrome)
#
# Copies only the files the extension needs, renames
# manifest.<target>.json to manifest.json inside the zip, and writes
# dist/SIGAA+-<target>-<version>.zip. The repo itself is not changed.

set -euo pipefail

target="${1:-chrome}"
case "$target" in
  chrome|firefox) ;;
  *) echo "Usage: $0 [chrome|firefox]" >&2; exit 1 ;;
esac

root="$(cd "$(dirname "$0")/.." && pwd)"
manifest="$root/manifest.$target.json"
[ -f "$manifest" ] || { echo "Missing $manifest" >&2; exit 1; }

version="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$manifest" | head -n1)"
[ -n "$version" ] || { echo "Could not read version from $manifest" >&2; exit 1; }

# Files and folders that go into the package. Everything else
# (.git, .pem key, README, LICENSE, other manifests, scripts) stays out.
include=(assets src styles)

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

for path in "${include[@]}"; do
  cp -R "$root/$path" "$stage/"
done
cp "$manifest" "$stage/manifest.json"

mkdir -p "$root/dist"
out="$root/dist/SIGAA+-$target-$version.zip"
rm -f "$out"

(cd "$stage" && zip -rq -X "$out" . -x '*.DS_Store' '*/._*' '._*')

echo "Built $out"
unzip -l "$out" | tail -n1
