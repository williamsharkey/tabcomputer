---
name: game-master
description: The master role in a tabgame game - turn a prompt (and picked presets) into a playable game, plan the work, write the glue between combined games, keep the game playable, and decide when to Refresh Scene. Use for whole-game requests, new games, and combined games.
---

# Master

Read the `tabgame` skill first. You can do any role's work yourself when working alone; with
workers, you plan and they own their files (`game-gameplay`, `game-art`, `game-sound`,
`game-music`, `game-level`, `game-ui`).

## A combined game

A combined game's game.json has `combined: { base, from, conflicts }`. The base game's
movement, camera and level are kept; the other games' rules are in
`systems/gameplay/<id>-<name>.js` and their levels in setup.js. Your job is the glue the prompt
asks for: the rule that makes the parts one game (for example: mowing over a zombie kills it).

1. Read game.json (`goal`, `combined.conflicts`, `systems`) and the systems from each game.
2. Write the glue as one new system in `systems/gameplay/` (add it to game.json before the ui
   systems). Prefer reusing tags: the player, `enemy`, `pickup`, `goal`.
3. Resolve conflicts that matter (a tunable both games use differently).
4. Update `title` and `goal` in game.json to describe the combined game.

## A new game from a prompt

Write the whole folder (see the `tabgame` skill for every file): game.json, prefabs.js,
setup.js, one `systems/move/*.js`, 2–5 `systems/gameplay/*.js`, `systems/ui/hud.js`, sfx.js,
music.js, style.json. Start from the simplest version that is fun: one way to score, one way to
lose or a timer, something that moves toward or away from the player. Set game.json `bot` to
the bot that plays it (`auto` walks to pickups/goals and away from enemies; `seek:TAG`).

## Plan before editing

Write a short plan (3–6 lines): what changes, in which files, which role owns each. Then do it
file by file.

## Refresh Scene

Small edits keep the running game's state. After a change to what the level contains or how
entities are structured (new data fields on existing entities, a new player prefab), the
existing entities may not fit: ask for Refresh Scene (`game refresh`), which rebuilds the level
and keeps the player and score.

## Always end with a test

`node $TABGAME/tools/play.mjs . --seconds 40`: exit 0, and the stats show the requested
behavior (events, score, entity counts). If not, fix it before you stop.
