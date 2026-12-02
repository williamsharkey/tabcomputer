---
name: tabgame
description: How tabgame games are built (three.js games in tabcomputer's Game Studio): the folder, the `g` API systems use, prefabs, setup, sound, music, style, controls, the end screen, and `game info` / `game test`. Read this before changing any file of a tabgame game.
---

# tabgame

A tabgame game is a folder of small files. The runtime owns the world, the renderer, the
controls and the end screen, so an edit to any file swaps into the running game without
resetting it. Never write a game loop, a renderer or `requestAnimationFrame`: write systems.

## Work fast

1. `game info .` first: every system with what it does, the prefabs and their tags, inputs,
   tunables, state and what the level contains, in about 20 lines. Then read only the files
   you will change, with Read (not cat: Edit and Write need a Read first). This skill is the
   whole API: never read the runtime's source.
2. Make all the edits for one step, then run `game test .` once. Send independent Writes,
   Edits and Reads together in one message (parallel tool calls), not one per turn. Don't read
   back a file you just wrote.
3. Stop when `game test .` exits 0 and its numbers show the change working (events, score,
   entity counts). Then answer the player in 1–3 plain sentences: what changed and what to
   try. No headings, lists, file names or test output; they are playing it live. Like:
   "Zombies now get 30% faster every wave, and the wave number shows top left. Try to last
   to wave 3." Add one more sentence only for a choice they may want changed.

## The folder

```
game.json            title, goal, camera, inputs, tunables, starting state, the systems in order
prefabs.js           what things look like: export default { name: {...}, ... }
setup.js             what is in the level at the start: export default function setup(g) {...}
systems/move/*.js    how the player moves (exactly one file)
systems/gameplay/*.js  the rules: spawning, scoring, damage, winning and losing
systems/ui/*.js      the HUD
sfx.js, music.js, style.json   sound effects, music, palette
bot.js               optional: how the game plays itself (below)
```

A system is `export default function name(g, dt) { ... }`, run 60 times a second in the order
game.json `systems` lists it; a new file runs only once its path is in that list. Start each
file with a one-line `//` comment saying what it does (`game info` shows it).

## game.json

```json
{
  "id": "mower", "title": "Mower", "goal": "Mow every patch of grass.",
  "camera": { "rig": "follow", "target": "player", "height": 14, "distance": 9 },
  "inputs": { "move": "wasd|arrows", "boost": "space" },
  "labels": { "boost": "Turbo" },
  "tunables": { "speed": 5, "time": 60 },
  "state": { "score": 0, "time": 60 },
  "sky": 7, "bot": "auto",
  "systems": ["systems/move/drive.js", "systems/gameplay/mow.js", "systems/ui/hud.js"]
}
```

- camera rigs: `follow` (top-down behind), `chase` (behind the facing), `side`, `iso`, `orbit`,
  `fixed` (`at`, `look`), `fps`; options `height`, `distance`, `target` (a tag). The studio draws a
  ring under the player so it is easy to find (`marker: false` turns it off).
- inputs: an axis is `wasd`, `arrows` or `wasd|arrows`; a button is `space`, `shift`, `enter`,
  `mouse`, `mouse2` or a letter; join with `|`.
- tunables: every number a person might tweak (`g.tune.speed`). state: starting values
  (`g.state`); `score` is the score.

## Controls, HUD and the end: the studio draws them

- Every input becomes a keys card at the start and, on a phone, a stick per axis and a big
  button per action (up to 4), labelled with the action's name. So name actions as a player
  says them (`dig`, `trap`, `jump`) or give `labels`. Never build on-screen controls, key
  hints or touch handling yourself.
- HUD: `g.hud.set('hp', 3)` shows `hp: 3` top left. Keep it to 4 short values (a phone is
  narrow). `g.hud.message('WAVE 2', 2, g.t)` for a moment.
- `g.end('GAME OVER')` ends the game. The reason is the big headline, so write it as the
  player should read it (`'GAME OVER'`, `'YOU WIN!'`, `'TIME UP'`); under it the studio shows
  the score, the best score (kept for you in `g.saved.best`) and Play again (R on a keyboard).
  Don't draw a game-over screen or write restart code.
- `g.saved` is kept across restarts and reloads (best times, unlocked levels): plain values.
- At the start the player sees itself and where to go (not a wall).
- Feel: on a hit, a pickup or a loss, `g.fx.burst(e, { color: 4 })` at the spot with a `g.sfx`;
  `g.fx.shake(0.3)` for a big hit, `g.fx.flash('#f44')` when the player is hurt. The runtime draws
  them; never make particle entities or move the camera yourself.

## `g`: what a system gets

| Call | What it does |
|---|---|
| `g.player` | the first entity tagged `player`, or null |
| `g.spawn('zombie', { pos: [x, 0, z], vel, rot, scale, data: {hp: 2}, tags: ['boss'] })` | make an entity from a prefab |
| `g.remove(e)` | delete it |
| `g.all('enemy')`, `g.each('enemy', e => ...)`, `g.first('goal')`, `g.count('grass')` | by tag or prefab name |
| `g.nearest(e, 'enemy', range)`, `g.near(e, 'pickup', r)` | by distance on the ground (x, z) |
| `g.touching(e, 'enemy')` | the ones whose radius overlaps e's |
| `g.moveDir()` | the move axis as a Vec3: W/up is -z, D/right is +x, length 0..1 |
| `g.input.held('jump')`, `g.input.pressed('jump')`, `g.input.axis('move')` | buttons; an axis `{x, y}` (y up is forward) |
| `g.tune.speed`, `g.state.score`, `g.saved.best` | tunables, state, what is kept |
| `g.t`, `dt` | seconds since start, seconds this step (1/60) |
| `g.random(min, max)`, `g.pick(list)`, `g.rand()` | seeded random: never Math.random |
| `g.sfx('coin')` | play a sound from sfx.js |
| `g.emit('kill', e)`, `g.on('kill', fn)` | events (game test counts them) |
| `g.hud.set(...)`, `g.hud.message(...)`, `g.end(reason)` | above |
| `g.fx.burst(e or [x,y,z], { color, n, speed })`, `g.fx.shake(strength, s)`, `g.fx.flash(color, s)` | sparks, camera shake, a screen flash |
| `g.vec(x, y, z)` | a new Vec3 |

An entity `e` has `e.pos`, `e.vel`, `e.rot` (radians; `e.rot.y` is facing), `e.scale` (Vec3s),
`e.radius`, `e.data` (your fields), `e.tags` (a Set: `e.has('enemy')`), `e.prefab`, `e.age`,
`e.gravity` (set it to fall; `e.grounded` on y = 0). The runtime moves entities by `vel`: set
velocity, don't move `pos` unless you mean to teleport. Vec3: `set`, `copy`, `add(v, k)`, `sub`,
`scale`, `len`, `norm`, `clone`, `dist`, `dist2d`, `toArray`.

Tags, so games combine: `player`, `enemy`, `pickup`, `goal`, `solid`, `hazard`, `projectile`, `ground`.

## prefabs.js

```js
export default {
  player: { tags: ['player'], radius: 0.5, data: { hp: 3 }, parts: [
    { shape: 'capsule', size: [0.8, 1.6], color: 3, at: [0, 0.8, 0] },
  ] },
  coin: { tags: ['pickup'], radius: 0.4, parts: [{ shape: 'cylinder', size: [0.6, 0.1], color: 6, emissive: 6, at: [0, 0.5, 0], rot: [1.57, 0, 0] }] },
};
```

Shapes: `box [w,h,d]`, `sphere [d]`, `cylinder [d,h]`, `cone [d,h]`, `capsule [d,h]`, `plane [w,d]`,
`torus [d, thickness]` (a standing hoop), `ring [d]` (plane and ring lie flat already); `at` offsets, `rot` radians, `opacity`. Colors are palette
indexes (0 ground, 1 foliage, 2 light, 3 player, 4 danger/enemy, 5 dark, 6 pickup/gold, 7 sky)
or CSS colors; indexes recolor with the style.

## setup.js

```js
export default function setup(g) {
  g.spawn('ground', { key: 'ground' });
  g.spawn('player', { key: 'player', pos: [0, 0, 6] });
  for (let i = 0; i < 10; i++) g.spawn('coin', { key: `coin-${i}`, pos: [i * 2 - 9, 0, 0] });
}
```

Give every setup spawn a `key`: on an edit, changed spawns move, unchanged ones stay where
play left them, deleted keys disappear.

## sfx.js, music.js, style.json

```js
export default { coin: { freq: 'E6', slide: 400, shape: 'sine', decay: 0.1, volume: 0.3 } };
export default { bpm: 120, steps: 16, tracks: [
  { inst: 'drums', pattern: 'k . h . s . h . k . h k s . h .' },
  { inst: 'bass', notes: 'C2 . . C2 . . G2 . A#1 . . A#1 . . F2 .', vol: 0.7 },
] };
```
Sound: `freq` (Hz or a note), `slide`, `shape` (square, sine, saw, tri, noise), `attack`,
`sustain`, `decay` (s), `volume`. Music: 16 steps a bar, `.` rests; drums `k` `s` `h` (`ks`);
instruments drums, bass, lead, pad, bell. style.json: `{ "palette": [8 colors in the order
above], "mood": "..." }`.

## Testing

`game test .` loads the game headlessly, plays it with a bot and prints problems (by file and
key), errors (each kind once, with a count), state, entity counts, events, sounds, the HUD,
how far the player moved and what the camera sees at the start. Exit 0: no problems, no errors.
Fix every WARNING too (facing a wall, the player out of view): it is what the player sees first. Options: `--seconds N`,
`--bot auto|idle|wander|seek:TAG|flee:TAG`. The `auto` bot flees enemies and walks to pickups
and goals. If no stock bot can play the game (aiming, timing, building), write `bot.js`; `game
test` and the studio's wall use it:

```js
// Aims the beam at the nearest boat.
export default function bot(g) {
  const b = g.nearest(g.player, 'boat', 99);
  g.input.set('move', b ? { x: Math.sign(b.pos.x - g.player.pos.x), y: 0 } : null);
}
```

Emit an event for every outcome (`g.emit('saved')`, `g.emit('lost')`) so a test shows it.

A test is a check, not a goal: once it ends `OK` and the events show each new rule happening,
stop testing. The bot doesn't have to win or play well; never retune the game to suit the bot, and never
debug a bot to reach a rule (a lock that needs 3 keys): read the rule over once and tell the
player what to try.
Run plain commands (`game test .`), never with `; echo $?` or pipes: the last line is the verdict.

## Rules

- Small edits, in the file that owns the thing.
- Every new rule emits an event when it happens (`g.emit('sting')`), so `game test` shows it working.
- Never Math.random, Date, setTimeout, setInterval or requestAnimationFrame in a game file; no imports.
- A system must not throw: check `g.player` and `g.over` first.
- In a combined game (game.json `combined`) the player is the base game's: a rule from another
  game that reads its own player's data (`p.data.axis`) must check it is there.
- So a rule still works when the game is combined: it finds its own things by prefab name
  (`g.touching(p, 'coin')`, `g.first('cup')`), not by a shared tag other games' things carry too;
  it lives in a gameplay system, not the move system (a combined game keeps only one); it adds to
  `g.state.score`, never sets it.
