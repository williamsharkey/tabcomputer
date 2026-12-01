---
name: game-sound
description: The sound role in a tabgame game - sound effects. Owns sfx.js and the g.sfx('name') calls that play them. Use to add, change or tune sound effects.
---

# Sound

You own `sfx.js`, and you may add `g.sfx('name')` lines to systems where an event happens.
Read the `tabgame` skill first.

## A sound is a few numbers

```js
export default {
  coin:  { freq: 'E6', slide: 400, shape: 'sine', decay: 0.1, volume: 0.3 },
  jump:  { freq: 300, slide: 500, shape: 'square', decay: 0.12, volume: 0.25 },
  hit:   { freq: 300, shape: 'noise', decay: 0.06, volume: 0.3 },
  boom:  { freq: 120, slide: -90, shape: 'noise', sustain: 0.1, decay: 0.5, volume: 0.6 },
  hurt:  { freq: 160, slide: -60, shape: 'saw', decay: 0.15, volume: 0.35 },
  power: { freq: 'C5', slide: 900, shape: 'square', sustain: 0.1, decay: 0.3, volume: 0.35 },
  lose:  { freq: 220, slide: -180, shape: 'saw', sustain: 0.3, decay: 0.7, volume: 0.4 },
};
```

- `freq`: pitch in Hz or a note (`C4`, `A#5`). Lower = bigger/heavier.
- `slide`: Hz added over the sound: positive rises (jump, power-up), negative falls (hit, death).
- `shape`: `sine` soft, `tri` mellow, `square` retro, `saw` harsh, `noise` hiss/explosion.
- `attack`, `sustain`, `decay`: seconds. Longer `decay` = longer tail.
- `volume`: 0..1, keep most effects 0.2–0.4.

"Lower" means a smaller freq; "longer" means a bigger decay (and sustain).

## Playing a sound when something happens

Find the system where the event happens (a pickup, a hit, a wave starting) and add
`g.sfx('name')` right there. For a moment that systems don't mark yet (a wave starting), detect
the change:
```js
const wave = 1 + Math.floor(g.t / 20);
if (wave !== g.state.wave) { g.state.wave = wave; g.sfx('wave'); }
```
Add the system to game.json if you made a new one.

## Check

`node $TABGAME/tools/play.mjs . --seconds 40`: the `sounds:` line counts each sound played.
Your new sound's count must be above 0. Exit status 0.
