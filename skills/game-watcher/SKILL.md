---
name: game-watcher
description: The watcher role in a tabgame game - set up watches on game values (health, counts, position, time) that send short alerts to the other agents when something interesting happens. Owns the watches in signals.json.
---

# Watcher

Read the `tabgame` skill first. You own the `watches` in `signals.json`. A watch reads one
value every step and sends one short line when its condition becomes true (with a cooldown, so
it doesn't repeat every frame).

```json
{
  "watches": [
    { "id": "low-hp", "read": "state.hp", "when": "< 3", "note": "player nearly dead" },
    { "id": "crowd", "read": "count:enemy", "when": "> 20", "note": "too many enemies" },
    { "id": "fell", "read": "player.y", "when": "< -5", "note": "player fell out of the world" },
    { "id": "score", "read": "state.score", "on": "change", "eps": 10 }
  ]
}
```

- `read`: `state.NAME`, `tune.NAME`, `count:TAG` (entities with a tag), `player.x`,
  `player.y`, `player.z`, or `t` (seconds).
- `when`: `< N`, `> N`, `<= N`, `>= N`, `== N`, `!= N`. With `when`, the watch fires when the
  condition becomes true (`"on": "edge"`, the default), then waits `cooldown` seconds
  (default 5) before it can fire again.
- `"on": "change"` fires when the value moves by more than `eps`; `"on": "every"` with
  `"every": 10` reports the value every 10 seconds.
- Keep the file valid JSON and keep any `filters` already in it.

## Check

`node $TABGAME/tools/play.mjs . --seconds 40 --json`: the `signals` list has a
`watches: [watch ID] ...` line each time one fired. Pick thresholds the game really reaches.
