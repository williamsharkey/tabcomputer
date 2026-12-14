#!/bin/bash
set -u; mkdir -p work && cd work; out=../report2.md; : > $out; C=../classify2.sh
pk() { d=$(echo "$1"|tr / _); mkdir -p $d; (cd $d && npm pack --silent "$2" >/dev/null 2>&1 && tar xzf *.tgz && rm -f *.tgz); f=$(find $d/package -type f -printf '%s %p\n' | sort -rn | head -1 | cut -d' ' -f2); $C "$1" "$f" >> $out; }
pk amp @ampcode/cli-linux-x64
pk opencode opencode-linux-x64
pk kilo @kilocode/cli-linux-x64
pk droid @factory/cli-linux-x64
pk claude @anthropic-ai/claude-code-linux-x64
pk copilot @github/copilot-linux-x64
pk codex @openai/codex@$(npm view @openai/codex version)-linux-x64
mkdir -p agy && curl -sSL "$(curl -s https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_amd64.json | jq -r .url)" | tar xz -C agy; $C agy agy/antigravity >> $out
curl -sSL https://x.ai/cli/grok-$(curl -s https://x.ai/cli/stable)-linux-x86_64 -o grok; $C grok-build grok >> $out
echo "### grok-build Cargo crates (top)" >> $out; grep -aoE '/\.cargo/registry/src/[^/]+/[a-z0-9_-]+-[0-9]+\.[0-9]+' grok | sed -E 's#.*/##' | sort -u | sed -E 's/-[0-9]+\.[0-9]+$//' | sort -u | tr '\n' ' ' | head -c 3000 >> $out; echo >> $out
echo "### copilot npm package (JS?)" >> $out; mkdir -p cp && (cd cp && npm pack --silent @github/copilot >/dev/null 2>&1 && tar xzf *.tgz && find package -type f -printf '%s %p\n' | sort -rn | head -8 && cat package/npm-loader.js | head -60) >> $out 2>&1
echo "### cursor JS: native requires" >> $out; mkdir -p cursor && curl -sSL "$(curl -sL https://cursor.com/install | grep -oE 'https://downloads.cursor.com/lab/[^/]+/')linux/x64/agent-cli-package.tar.gz" | tar xz --strip-components=1 -C cursor
(cd cursor && grep -ohE 'require\([^)]{0,80}\.node[^)]{0,20}\)|"[a-z0-9_.-]+\.node"' *.js | sort | uniq -c | sort -rn | head -20; ls; head -c 600 cursor-agent 2>/dev/null; echo; cat package.json 2>/dev/null | head -30) >> $out 2>&1
echo "### amp: is its JS readable" >> $out; strings -n 40 amp/package/* 2>/dev/null | grep -m3 -E 'ampcode|sourcegraph' >> $out
