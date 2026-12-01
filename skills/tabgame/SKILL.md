---
name: tabgame
description: How tabgame games are built (three.js games in tabcomputer's Game Studio): the folder layout, the `g` API systems use, prefabs, setup, sound, music, style, and how to test a change headlessly with play.mjs. Read this before changing any file of a tabgame game.
---

# tabgame

A tabgame game is a folder of small files. The runtime owns the world, so an edit to any
file swaps into the running game without resetting it. Never write a game loop, a
renderer, or `requestAnimationFrame`: write systems.

## The folder

```
game.json            title, goal, camera, inputs, tunables, starting state, the list of systems
prefabs.js           what things look like (art): export default { name: {...}, ... }
setup.js             what is in the level at the start: export default function setup(g) {...}
systems/move/*.js    how the player moves (exactly one movement scheme)
systems/gameplay/*.js  the rules: spawning, scoring, damage, winning and losing
systems/ui/*.js      the HUD
sfx.js               sound effects as numbers
music.js             the music as step patterns
style.json           the palette and mood
```

Every system file is `export default function name(g, dt) { ... }`. It runs 60 times a
second, in the order game.json lists it. A new system file only runs once its path is in
game.json `systems`.

## game.json

```json
{
  "id": "mower", "title": "Mower", "goal": "Mow every patch of grass.",
  "tags": ["mow", "timer", "top-down"],
  "camera": { "rig": "follow", "target": "player", "height": 14, "distance": 9 },
  "inputs": { "move": "wasd|arrows", "boost": "space" },
  "tunables": { "speed": 5, "time": 60 },
  "state": { "score": 0, "time": 60 },
  "sky": 7,
  "systems": ["systems/move/drive.js", "systems/gameplay/mow.js", "systems/ui/hud.js"]
}
```

- camera rigs: `follow` (top-down behind), `chase` (behind the target's facing), `side`, `iso`,
  `orbit`, `fixed` (with `at` and `look`), `fps`. Options: `height`, `distance`, `target` (a tag).
- inputs: an axis is `wasd`, `arrows` or `wasd|arrows`; a button is `space`, `shift`, `enter`,
  `mouse`, `mouse2` or one letter (`e`, `f`...). Joined with `|`.
- tunables: numbers or true/false. Systems read them as `g.tune.speed`. Put every number a
  person might want to tweak here.
- state: the game's starting values (`g.state`). `score` is the score.

## `g`: what a system gets

| Call | What it does |
|---|---|
| `g.player` | the first entity tagged `player`, or null |
| `g.spawn('zombie', { pos: [x, 0, z], vel, rot, scale, data: {hp: 2}, tags: ['boss'] })` | make an entity from a prefab |
| `g.remove(e)` | delete it |
| `g.all('enemy')`, `g.each('enemy', e => ...)`, `g.first('goal')`, `g.count('grass')` | find by tag or prefab name |
| `g.nearest(e, 'enemy', range)`, `g.near(e, 'pickup', r)` | by distance on the ground (x, z) |
| `g.touching(e, 'enemy')` | the ones whose radius overlaps e's |
| `g.moveDir()` | the move keys as a direction: W/up is -z, D/right is +x (a Vec3, length 0..1) |
| `g.input.held('jump')`, `g.input.pressed('jump')` | a button held now / pressed this step |
| `g.input.axis('move')` | `{x, y}` raw axis (y up is forward) |
| `g.tune.speed` | a tunable |
| `g.state.score += 1` | game state (shown to tests, kept by Refresh Scene) |
| `g.t`, `dt` | seconds since start, seconds this step (1/60) |
| `g.random(min, max)`, `g.pick(list)`, `g.rand()` | seeded random: never use Math.random |
| `g.sfx('coin')` | play a sound from sfx.js |
| `g.emit('kill', e)`, `g.on('kill', fn)` | game events (tests count them) |
| `g.hud.set('score', 3)`, `g.hud.message('WAVE 2', 2, g.t)` | the HUD |
| `g.end('you win')` | game over; `g.over` is the reason after that |
| `g.vec(x, y, z)` | a new Vec3 |

An entity `e` has: `e.pos`, `e.vel`, `e.rot` (radians; `e.rot.y` is facing), `e.scale` (Vec3s),
`e.radius`, `e.data` (your fields: hp, speed...), `e.tags` (a Set: `e.has('enemy')`),
`e.prefab`, `e.age` (seconds alive), `e.gravity` (set it to fall; `e.grounded` when on y = 0).
The runtime moves every entity by its `vel` each step: set velocity, don't move `pos` by hand
unless you mean to teleport. Vec3 has `set`, `copy`, `add(v, k)`, `sub`, `scale`, `len`, `norm`,
`clone`, `dist`, `dist2d`, `toArray`.

Tags to use, so games combine: `player`, `enemy`, `pickup`, `goal`, `solid` (blocks),
`hazard`, `projectile`, `ground`.

## prefabs.js (art)

```js
export default {
  player: { tags: ['player'], radius: 0.5, data: { hp: 3 }, parts: [
    { shape: 'capsule', size: [0.8, 1.6], color: 3, at: [0, 0.8, 0] },
  ] },
  coin: { tags: ['pickup'], radius: 0.4, parts: [{ shape: 'cylinder', size: [0.6, 0.1], color: 6, emissive: 6, at: [0, 0.5, 0], rot: [1.57, 0, 0] }] },
};
```

Shapes: `box [w,h,d]`, `sphere [d]`, `cylinder [d,h]`, `cone [d,h]`, `capsule [d,h]`,
`plane [w,d]` (flat on the ground), `torus [d, thickness]`, `ring [d]`. `at` is the offset from
the entity, `rot` is radians. Colors are palette indexes, so a style change recolors everything.
The palette's meaning is the same in every game: 0 ground, 1 foliage, 2 light, 3 player,
4 danger/enemy, 5 dark, 6 pickup/gold, 7 sky. A CSS color like `"#ff8800"` also works.

## setup.js (the level)

```js
export default function setup(g) {
  g.spawn('ground', { key: 'ground' });
  g.spawn('player', { key: 'player', pos: [0, 0, 6] });
  for (let i = 0; i < 10; i++) g.spawn('coin', { key: `coin-${i}`, pos: [i * 2 - 9, 0, 0] });
}
```

Give every setup spawn a `key`. When setup.js changes, things whose spawn you changed move,
things you didn't change stay where play left them, and keys you deleted disappear.

## sfx.js and music.js

```js
export default { coin: { freq: 'E6', slide: 400, shape: 'sine', decay: 0.1, volume: 0.3 } };
```
Sound: `freq` (Hz or a note like C5), `slide` (Hz change over the sound), `shape`
(square, sine, saw, tri, noise), `attack`, `sustain`, `decay` (seconds), `volume` (0..1).

```js
export default { bpm: 120, steps: 16, tracks: [
  { inst: 'drums', pattern: 'k . h . s . h . k . h k s . h .' },
  { inst: 'bass', notes: 'C2 . . C2 . . G2 . A#1 . . A#1 . . F2 .', vol: 0.7 },
] };
```
Music: each track has 16 steps per bar (or a multiple). `.` is a rest. Drums: `k` kick, `s`
snare, `h` hat (combine: `ks`). Instruments: drums, bass, lead, pad, bell. A change starts on
the next bar.

## style.json

```json
{ "palette": ["#4f7a35", "#7cc04b", "#f2e8c9", "#d9462b", "#8a8a8a", "#2b2b2b", "#e8b93c", "#9fd3f0"], "mood": "sunny toy lawn" }
```
Eight colors in the order above.

## Test every change

```
game test . --seconds 20                    # in tabcomputer
node $TABGAME/tools/play.mjs . --seconds 20 # anywhere else (your task says which)
```

It loads the game headlessly, plays it with a bot, and prints problems (bad files, each named
by file and key), errors (each kind once, with how many times), the state, entity counts,
events, sounds, how far the player moved and what was drawn. Exit status 0 means no problems
and no errors. Options: `--bot auto|wander|idle|seek:TAG|flee:TAG`, `--seconds N`, `--seed N`,
`--json`. The `auto` bot flees enemies closer than 3 and walks to the nearest `pickup`, `goal`
or `target`; game.json `"bot": "seek:sheep"` picks the bot that plays this game by default.
Run it after every change, and read what it says before you stop: a game that
loads but where nothing happens (score stays 0, nothing spawns) is not finished.

## Rules

- Small edits. Change the file that owns the thing.
- Numbers people tune go in `tunables`.
- Never use Math.random, Date, setTimeout, setInterval or requestAnimationFrame in a game file.
- A system must not throw: check `g.player` exists and `g.over` before acting.
- In a combined game (game.json has `combined`), the player is the base game's: a rule from
  another game that reads its own player's data (`p.data.axis`) must check it is there.
- Don't import three.js or anything else; `g` has what a system needs.
