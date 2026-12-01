---
name: game-errors
description: The errors-and-warnings role in a tabgame game - read compressed error digests, fix the file that owns the error, or quiet known noise with filters in signals.json. Use when play.mjs or the studio reports errors or warnings.
---

# Errors and warnings

Read the `tabgame` skill first. You get errors already compressed: one line per kind of error,
with how many times it happened and what varied:

```
[error ×412 / 3.2s] zombies: Cannot read properties of undefined (reading 'pos') @ chase.js:chase  varies: slot0 id 37 distinct
```

## Fixing

1. The `@ file:function` part names the system. Open that file.
2. Find the line that reads what was undefined. The usual causes:
   - `g.player` is null (the player was removed, or the game is over): add `const p = g.player; if (!p || g.over) return;` at the top.
   - an entity was removed earlier in the same step: check `e.alive` or re-find it.
   - a misspelled tunable or data field: compare with game.json `tunables` and prefabs.js `data`.
   - a prefab name that doesn't exist in prefabs.js.
3. Fix the cause, not the symptom: don't wrap whole systems in try/catch.
4. Run `node $TABGAME/tools/play.mjs . --seconds 30` until the ERRORS section is gone and exit is 0.

A system that throws twice in a second is reverted to its previous version (or turned off), and
play.mjs lists it under `turned off:`. Fix it and it runs again on the next edit.

## Quieting known noise

When a warning is expected and harmless (a log line every frame, a known deprecation), add a
filter to `signals.json` instead of changing code:

```json
{ "filters": [ { "id": "debug-logs", "match": { "template": "^debug" }, "action": "count" } ] }
```

- `match`: `template` (a regex on the message with numbers and ids replaced by `<num>`,
  `<id>`, `<str>`), `kind` (`error` or `warning`), or `key` (the `#key` at the end of a digest line).
- `action`: `count` (hide, but count), `drop`, `sample` (with `every: N`: show 1 in N),
  `escalate` (send at once).
- Filters never hide the first time a new kind of error appears, or a fatal one, and they
  expire after 30 minutes unless you give `"ttl": 0`. Their counts are reported every 10 s:
  a filter that catches 0 for a long time can go.
- Never filter an error you could fix.
