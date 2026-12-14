#!/bin/bash
# src-probe.sh: can the open-source Go CLI (crush) build for wasm, and which Bun APIs does opencode's source use
set -u
out=../src-report.md; mkdir -p src && cd src
echo "## crush (Go) to WebAssembly" > $out
git clone -q --depth 1 https://github.com/charmbracelet/crush && cd crush
echo "go: $(grep -m1 '^go ' go.mod)  modules: $(grep -c '^\s' go.mod)" >> $out
for t in wasip1 js; do
  echo "### GOOS=$t GOARCH=wasm" >> $out; echo '```' >> $out
  GOOS=$t GOARCH=wasm timeout 900 go build -o /tmp/crush-$t.wasm . > /tmp/b-$t.log 2>&1 && echo "BUILT $(stat -c %s /tmp/crush-$t.wasm) bytes" >> $out
  grep -oE '^[^ :]+/[^/ :]+\.go' /tmp/b-$t.log | sed -E 's#^.*/pkg/mod/##; s#@[^/]+/.*##' | sort | uniq -c | sort -rn | head -20 >> $out
  grep -E 'undefined|imports|build constraints' /tmp/b-$t.log | head -25 >> $out
  echo '```' >> $out
done
cd ..
echo "## opencode (TypeScript on Bun): Bun APIs in its source" >> $out
git clone -q --depth 1 https://github.com/sst/opencode && cd opencode
echo '```' >> $out
grep -rhoE 'Bun\.[a-zA-Z]+' packages/opencode/src | sort | uniq -c | sort -rn | head -30 >> $out
echo "bun: imports:" >> $out; grep -rhoE "from ['\"]bun:[a-z]+['\"]" packages/opencode/src | sort | uniq -c >> $out
echo "native deps:" >> $out; jq -r '.dependencies|keys[]' packages/opencode/package.json | grep -E 'tree-sitter|pty|sqlite|opentui|keytar|sharp|parcel|lmdb|napi|native' >> $out
echo '```' >> $out
