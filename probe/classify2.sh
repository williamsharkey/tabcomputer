#!/bin/bash
# classify2.sh NAME FILE: runtime markers counted over the whole file
n=$1; f=$2
c() { grep -ac -- "$1" "$f"; }
bun=$(c '---- Bun! ----'); bunsec=$(readelf -SW "$f" 2>/dev/null | awk '$2==".bun"{print strtonum("0x"$6)}')
sea=$(c NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2); seablob=$(c NODE_SEA_BLOB)
gover=$(go version "$f" 2>/dev/null | awk '{print $2}'); goid=$(c 'Go build ID'); gort=$(c 'runtime.goexit')
rust=$(grep -aoE '/rustc/[0-9a-f]{40}' "$f" | sort -u | wc -l)
zig=$(c 'zig/lib/std'); v8=$(c 'v8::internal'); chromium=$(c 'chromium'); cxx=$(c 'GLIBCXX_3')
bunv=$(grep -aoE 'Bun v[0-9]+\.[0-9]+\.[0-9]+' "$f" | sort | uniq -c | sort -rn | head -1 | awk '{print $3}')
nodev=$(grep -aoE 'node/v[0-9]+\.[0-9]+\.[0-9]+|v[0-9]{2}\.[0-9]+\.[0-9]+\b' "$f" | head -1)
bc=$(c '// @bun @bytecode'); js=$(c '^// @bun')
bunapi=$(grep -aoE '\bBun\.[a-zA-Z]+' "$f" | sort | uniq -c | sort -rn | head -10 | awk '{printf "%s:%s ", $2, $1}')
napi=$(grep -aoE '[A-Za-z0-9_.-]+\.node\b' "$f" | grep -v '^\.' | sort -u | head -10 | tr '\n' ' ')
echo "### $n ($(( $(stat -c %s "$f") / 1048576 )) MB)"
echo "bunTrailer=$bun bunSection=${bunsec:-none} bunVersion=$bunv jsModules=$js bytecodeModules=$bc"
echo "nodeSEA=$sea seaBlob=$seablob node=$nodev | go=$gover goBuildID=$goid goexit=$gort | rustc=$rust zig=$zig v8internal=$v8 chromium=$chromium libstdc++=$cxx"
[ "$bun" -gt 0 ] && echo "Bun APIs: $bunapi" && echo "native addons named: $napi"
echo
