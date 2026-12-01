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

At most 4 values, short names, whole numbers (`Math.ceil` a timer): a phone is narrow.
The best score is kept for you in `g.saved.best` (show it with `g.hud.set('best', g.saved.best ?? 0)`).
The end screen is the studio's: `g.end('time up')` shows the reason, the score, the best and
Play again. Don't draw your own, and don't show key hints (the studio's keys card does).

The HUD is text: `game test . --seconds 30` prints it on the `hud:` line
(values, then the current message). Exit 0.
