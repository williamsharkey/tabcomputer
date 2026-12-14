#!/bin/bash
set -u; P=$PWD; mkdir -p work3 && cd work3; out=$P/report3.md; : > $out
pk() { d=$(echo "$1"|tr / _); mkdir -p $d; (cd $d && npm pack --silent "$2" >/dev/null 2>&1 && tar xzf *.tgz && rm -f *.tgz); f=$(find $d/package -type f -printf '%s %p\n' | sort -rn | head -1 | cut -d' ' -f2); node $P/bungraph.mjs "$f" "$1" >> $out 2>&1; rm -rf $d; }
pk amp @ampcode/cli-linux-x64
pk opencode opencode-linux-x64
pk kilo @kilocode/cli-linux-x64
pk droid @factory/cli-linux-x64
pk claude @anthropic-ai/claude-code-linux-x64
d=copilot; mkdir -p $d; (cd $d && npm pack --silent @github/copilot-linux-x64 >/dev/null 2>&1 && tar xzf *.tgz && rm -f *.tgz); ls -la $d/package >> $out; node $P/sea.mjs $d/package/copilot copilot >> $out 2>&1; rm -rf $d
