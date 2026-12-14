#!/bin/bash
# classify.sh NAME FILE: what runtime a CLI's executable carries, and its size
n=$1; f=$2
sz=$(stat -c %s "$f")
rt=unknown; extra=""
if tail -c 64 "$f" | grep -aq -- '---- Bun! ----'; then rt=bun
  extra="bun=$(grep -aoE 'Bun v[0-9]+\.[0-9]+\.[0-9]+' "$f" | head -1)"
  sec=$(readelf -SW "$f" 2>/dev/null | awk '$2==".bun"{print strtonum("0x"$6)}'); [ -n "$sec" ] && extra="$extra bunSection=$sec"
  extra="$extra bytecodeModules=$(grep -ac '// @bun @bytecode' "$f") jsModules=$(grep -ac '^// @bun' "$f") BunDot=$(grep -ao 'Bun\.[a-zA-Z]*' "$f" | sort | uniq -c | sort -rn | head -12 | awk '{printf "%s:%s,", $2, $1}') napi=$(grep -aoE '[a-z0-9_-]+\.node\b' "$f" | sort -u | head -8 | tr '\n' ',')"
elif grep -aq NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2 "$f"; then rt=node-sea
  extra="node=$(grep -aoE 'node/v[0-9]+\.[0-9]+\.[0-9]+' "$f" | head -1) blobNote=$(readelf -nW "$f" 2>/dev/null | grep -c NODE_SEA)"
elif go version -m "$f" >/dev/null 2>&1; then rt=go
  extra="$(go version -m "$f" | awk 'NR==1{print $2} /CGO_ENABLED|GOAMD64|-tags/{printf " %s", $2"="$3}')"
elif grep -aq d3n0l4nd "$f"; then rt=deno
elif grep -aqE '/rustc/[0-9a-f]{40}' "$f"; then rt=rust
  extra="rustc=$(grep -aoE 'rustc/[0-9a-f]{12}' "$f" | head -1) tokio=$(grep -ac 'tokio-' "$f") v8=$(grep -ac 'v8::' "$f") deno_core=$(grep -ac 'deno_core' "$f") quickjs=$(grep -aci quickjs "$f")"
elif head -c 4 "$f" | grep -q $'\x7fELF'; then rt=elf-other
else rt="text:$(head -c 40 "$f" | tr -dc '[:print:]')"
fi
dyn=$(file -b "$f" | grep -oE 'statically linked|dynamically linked|static-pie linked' | head -1)
libs=$(ldd "$f" 2>/dev/null | awk '{print $1}' | tr '\n' ' ' | head -c 200)
t0=$(date +%s.%N); v=$(timeout 30 "$f" --version </dev/null 2>&1 | head -1 | head -c 80); t1=$(date +%s.%N)
ms=$(echo "($t1-$t0)*1000/1" | bc)
rss=$( { /usr/bin/time -f %M timeout 30 "$f" --version </dev/null >/dev/null 2>/dev/null; } 2>&1 | tail -1)
echo "| $n | $rt | $((sz/1048576)) MB | $dyn | ${ms} ms | ${rss} KB | $extra | $v | $libs |"
