---
name: game-ui
description: The UI role in a tabgame game - the HUD the player reads. Owns systems/ui/. Use to show values, messages, counters or banners on screen.
---

# UI

You own `systems/ui/*.js`. Read the `tabgame` skill first. UI systems run last and only read
the game: they never change state, spawn or remove.

```js
export default function hud(g) {
  g.hud.set('score', g.state.score);              // shown as "score: 12"
  g.hud.set('zombies', g.count('enemy'));          // counts by tag
  g.hud.set('time', Math.ceil(g.state.time));
}
```

A message in the middle of the screen for a few seconds, once per moment (remember what you
showed in state so it's shown once):
```js
if (g.state.wave !== g.state.shownWave) { g.state.shownWave = g.state.wave; g.hud.message(`WAVE ${g.state.wave}`, 2, g.t); }
```

The HUD is text: `node $TABGAME/tools/play.mjs . --seconds 30` prints it on the `hud:` line
(values, then the current message). Exit 0.
