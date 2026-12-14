#!/bin/bash
# probe.sh: fetch each agent CLI's linux-x64 build and classify it
set -u
mkdir -p work && cd work
echo "| CLI | runtime | size | linking | --version | max RSS | details | version output | libs |" > ../report.md
echo "|---|---|---|---|---|---|---|---|---|" >> ../report.md
C=../classify.sh
npmpkg() { # name pkg path-in-package
  d=$(echo "$1" | tr / _); mkdir -p $d && (cd $d && npm pack --silent "$2" >/dev/null 2>&1 && tar xzf *.tgz) 
  f="$d/package/$3"; [ -f "$f" ] || f=$(find $d/package -type f -printf '%s %p\n' | sort -rn | head -1 | cut -d' ' -f2)
  if [ -n "$f" ] && [ -f "$f" ]; then chmod +x "$f"; $C "$1" "$f" >> ../report.md; else echo "| $1 | MISSING ($2) |" >> ../report.md; fi
}
npmpkg codex @openai/codex@$(npm view @openai/codex version)-linux-x64 none
npmpkg copilot @github/copilot-linux-x64 copilot
npmpkg amp @ampcode/cli-linux-x64 none
npmpkg opencode opencode-linux-x64 bin/opencode
npmpkg kilo @kilocode/cli-linux-x64 bin/kilo
npmpkg droid @factory/cli-linux-x64 droid
npmpkg claude @anthropic-ai/claude-code-linux-x64 claude
npmpkg qwen-native @qwen-code/native-linux-x64 none
npmpkg grok-npm @xai-official/grok-linux-x64 none
# not on npm
curl -sSL https://x.ai/cli/grok-$(curl -s https://x.ai/cli/stable)-linux-x86_64 -o grok && chmod +x grok && $C grok-build grok >> ../report.md
mkdir -p agy && curl -sSL "$(curl -s https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_amd64.json | jq -r .url)" | tar xz -C agy
echo "agy files:" >> ../files.txt; find agy -type f -printf '%s %p\n' >> ../files.txt
for f in $(find agy -type f -size +5M); do $C agy:$(basename $f) $f >> ../report.md; done
mkdir -p cursor && curl -sSL "$(curl -sL https://cursor.com/install | grep -oE 'https://downloads.cursor.com/lab/[^/]+/')linux/x64/agent-cli-package.tar.gz" | tar xz --strip-components=1 -C cursor
echo "cursor files:" >> ../files.txt; find cursor -maxdepth 2 -printf '%s %p\n' | sort -rn | head -25 >> ../files.txt
for f in $(find cursor -maxdepth 1 -type f -size +5M); do $C cursor:$(basename $f) $f >> ../report.md; done
# whatever didn't match above: list large files of each package
echo "large files:" >> ../files.txt; find . -path ./cursor -prune -o -type f -size +5M -printf '%s %p\n' | sort -rn >> ../files.txt
