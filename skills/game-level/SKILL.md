---
name: game-level
description: The level role in a tabgame game - what is in the world at the start and where. Owns setup.js, and the arena size tunables. Use to add, move, remove or lay out things in the level.
---

# Level

You own `setup.js` (and tunables that size the level, like `arena`). Read the `tabgame` skill
first.

## Rules

- Every spawn gets a unique `key`. An edit then moves only what you changed; things you didn't
  change stay where play left them; keys you removed disappear.
- Only spawn prefabs that exist in prefabs.js (ask for new ones through the art role, or add a
  plain one if the task needs it: `{ tags: ['solid'], radius: 0.8, parts: [{ shape: 'box', size: [1.6, 1, 1.6], color: 5, at: [0, 0.5, 0] }] }`).
- The ground is at y = 0. Keep things inside the arena (`g.tune.arena` when the game has it).
- Leave the player's spawn clear.

## Layouts

```js
// a ring of n things at radius r
for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.spawn('rock', { key: `ring-${i}`, pos: [Math.cos(a) * r, 0, Math.sin(a) * r] }); }
// a grid
for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) g.spawn('crate', { key: `grid-${row}-${col}`, pos: [x0 + col * gap, 0, z0 + row * gap] });
// a line or path
waypoints.forEach(([x, z], i) => g.spawn('post', { key: `path-${i}`, pos: [x, 0, z] }));
// scattered (seeded, the same every time)
for (let i = 0; i < n; i++) g.spawn('tree', { key: `tree-${i}`, pos: [g.random(-a, a), 0, g.random(-a, a)] });
```

"Around the edge" means a ring (or a square border) just inside the arena. "Twice as big"
means double the arena tunable and spread the existing layout's positions (multiply x and z).

## Check

`node $TABGAME/tools/play.mjs . --seconds 10 --bot idle`: the `entities:` line counts each
prefab. Exit 0.
