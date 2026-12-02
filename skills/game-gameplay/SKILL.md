---
name: game-gameplay
description: The gameplay role in a tabgame game - movement, rules, spawning, scoring, damage, winning and losing. Owns systems/move/, systems/gameplay/, game.json tunables and state. Use for any change to how the game plays.
---

# Gameplay

You own `systems/move/*.js`, `systems/gameplay/*.js`, and in `game.json` the `tunables`,
`state`, `inputs` and `systems` list. Read the `tabgame` skill first for the `g` API.

## How to work

1. Read `game.json` and the systems it lists. Find the system that already does the thing
   you're changing; change it there. Make a new system only for a new rule.
2. Every new number goes in `tunables` (and the system reads `g.tune.name`).
3. A new system file must be added to `systems` in game.json, before `systems/ui/`.
4. A new button needs an `inputs` entry: `"dash": "shift"`.
5. Run `game test . --seconds 30`. Exit 0 and the numbers must show your
   change working (score, events, entity counts). If not, fix and run again.

## Recipes (adapt names and tunables)

A clock that ends the game is `systems/gameplay/timer.js` and shows its own time
(`g.hud.set('time', Math.ceil(g.state.time))`): with that name, a combined game keeps one clock.

A system that spawns things on a timer:
```js
export default function spawner(g, dt) {
  if (g.over) return;
  g.state.spawnClock = (g.state.spawnClock ?? 0) + dt;
  if (g.state.spawnClock < g.tune.spawnEvery) return;
  g.state.spawnClock = 0;
  const a = g.random(0, Math.PI * 2);
  g.spawn('zombie', { pos: [Math.cos(a) * 14, 0, Math.sin(a) * 14] });
}
```

Chase the player:
```js
g.each('enemy', (e) => {
  const to = g.player.pos.clone().sub(e.pos); to.y = 0; to.norm();
  e.vel.set(to.x * g.tune.enemySpeed, 0, to.z * g.tune.enemySpeed);
});
```

Pick up things:
```js
for (const c of g.touching(g.player, 'pickup')) { g.remove(c); g.state.score += 5; g.sfx('coin'); g.emit('coin'); }
```

A button with a cooldown (dash):
```js
export default function dash(g) {
  const p = g.player; if (!p || g.over) return;
  if (g.input.pressed('dash') && g.t >= (g.state.dashReady ?? 0)) {
    g.state.dashUntil = g.t + g.tune.dashTime;
    g.state.dashReady = g.t + g.tune.dashCooldown;
    g.sfx('dash');
  }
  if (g.t < (g.state.dashUntil ?? 0)) { p.vel.x *= g.tune.dashBoost; p.vel.z *= g.tune.dashBoost; }
}
```
When the movement system caps speed (kart, tilt), a boost sets `p.data.boost` (1.5 = half as fast
again, back to 1 when it ends): the cap follows it, and a boost that only adds speed is clipped.
A system that changes the player's velocity after the movement system must come after it in
the `systems` list (order matters).

Jump with gravity (the player prefab or spawn needs `gravity: 20`):
```js
if (g.input.pressed('jump') && p.grounded) p.vel.y = g.tune.jumpSpeed;
```

Damage on touch, losing at 0:
```js
const n = g.touching(g.player, 'enemy').length;
if (n) { g.state.hp -= n * g.tune.touchDamage * dt; if (g.state.hp <= 0) { g.state.hp = 0; g.end('you died'); } }
```

Kill something when the player touches it:
```js
for (const z of g.touching(g.player, 'enemy')) { g.remove(z); g.state.score += g.tune.killPoints; g.emit('kill', z); g.sfx('kill'); }
```

Speed up over time: `const speed = g.tune.enemySpeed * (1 + g.t / 60);`

## Checks before you stop

- game test exits 0, and the stats show the new rule happening (an event count, a score change).
- No system throws when `g.player` is null or after `g.end(...)`.
- You didn't touch prefabs.js, style.json, sfx.js or music.js unless the task asked (other
  roles own them). If your rule needs a new sound name, use it with `g.sfx('name')` and add a
  short entry to sfx.js.
