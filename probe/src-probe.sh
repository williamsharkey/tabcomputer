#!/bin/bash
# src-probe.sh: can the open-source Go CLI (crush) build for wasm, and which Bun APIs does opencode's source use
set -u
out=$PWD/src-report.md; mkdir -p src && cd src
echo "## crush (Go) to WebAssembly" > $out
git clone -q --depth 1 https://github.com/charmbracelet/crush && cd crush
echo "$(grep -m1 '^go ' go.mod), $(grep -c '^\s' go.mod) module lines" >> $out
for t in wasip1 js; do
  echo "### GOOS=$t GOARCH=wasm" >> $out; echo '```' >> $out
  if GOOS=$t GOARCH=wasm timeout 900 go build -o /tmp/crush-$t.wasm . > /tmp/b-$t.log 2>&1; then echo "BUILT $(stat -c %s /tmp/crush-$t.wasm) bytes" >> $out
  else
    echo "failing packages:" >> $out; grep -E '^# ' /tmp/b-$t.log | sed -E 's#^\# ##' | sort -u | head -30 >> $out
    echo "first errors:" >> $out; grep -vE '^# |too many errors' /tmp/b-$t.log | head -30 >> $out
  fi
  echo '```' >> $out
done
cd ..
echo "## opencode (TypeScript on Bun): Bun APIs in its source" >> $out
git clone -q --depth 1 https://github.com/sst/opencode && cd opencode
pkg=$(dirname "$(grep -rl --include=package.json '"name": *"opencode"' . | grep -v node_modules | head -1)")
echo "package dir: $pkg" >> $out; echo '```' >> $out
grep -rhoE '\bBun\.[a-zA-Z]+' "$pkg/src" | sort | uniq -c | sort -rn | head -30 >> $out
echo "bun: imports:" >> $out; grep -rhoE "from ['\"]bun:[a-z]+['\"]|from ['\"]bun['\"]" "$pkg/src" | sort | uniq -c >> $out
echo "deps that are native or Bun-specific:" >> $out; jq -r '(.dependencies//{})|keys[]' "$pkg/package.json" | grep -iE 'tree-sitter|pty|sqlite|opentui|keytar|sharp|parcel|napi|native|bun|zig' >> $out
echo '```' >> $out
