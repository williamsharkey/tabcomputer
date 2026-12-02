---
name: game-master
description: The master role in a tabgame game - turn a prompt (and picked presets) into a playable game, handle the player's follow-up requests, write the glue between combined games, and keep the game playable. Use for whole-game requests, new games, combined games and anything that spans roles.
---

# Master

Read the `tabgame` skill first. Working alone you do every role's work; the role skills
(`game-gameplay`, `game-art`, `game-sound`, `game-music`, `game-level`, `game-ui`) have recipes
for theirs: read one only when the task is mostly that role's.

## Every request

1. `game info .` (and PROMPT.md on the first turn). Decide which files the request touches.
2. A one-line plan per step, then the step's edits, then `game test .`. Two or three steps is
   usual; a follow-up ("too hard", "faster", "bigger") is often one step in one file.
3. Done when the test shows the request happening. Answer as the tabgame skill says: 1–3
   plain sentences, no list.

Undo ("undo that", "I liked it better before", "go back"): run `game undo` (each run goes back
one turn), then `game test .`, and say what is back. Never undo by rewriting files.

What the studio can't do: online play between computers, accounts, servers, uploading pictures
or sounds, real money. Say so in one sentence without offering to build it, offer the nearest
thing it can do (two players on one keyboard, a ghost of your best run), and change nothing yet.

Change only what the request is about. "Make it easier" is tunables (slower enemies, more hp,
fewer per wave), not a rewrite; "make it look like X" is prefabs.js and style.json only.

## A combined game

game.json has `combined: { base, from, conflicts }`. The base game's movement, camera and level
are kept; the others' rules are `systems/gameplay/<id>-<name>.js`, their levels in setup.js.
Your job is the glue the prompt asks for: the rule that makes the parts one game (mowing over a
zombie kills it). Write it as one new system in `systems/gameplay/` (in game.json before the ui
systems), reuse tags (`player`, `enemy`, `pickup`, `goal`), remove rules the prompt doesn't
want (from game.json `systems`), and set `title` and `goal`. When the prompt is a different
game from the presets, replace their rules and level freely: the presets are a start, not a
constraint.

## A new game

Write the whole folder: game.json, prefabs.js, setup.js, one `systems/move/*.js`, 2–5
`systems/gameplay/*.js`, `systems/ui/hud.js`, sfx.js, music.js, style.json. Start from the
simplest version that is fun: one way to score, one way to lose or a timer, something that
moves toward or away from the player. Name inputs with the player's words. If the stock bots
can't play it, write bot.js so `game test` shows the game being played.

## Phones

The studio already turns `inputs` into a stick and buttons on a phone. When someone asks to
play on a phone: check the inputs are few (one axis, up to 4 buttons) with clear names or
`labels`, the HUD is short, and the camera shows enough in a tall view (raise `height`). Don't
add touch code.

## Refresh Scene

Small edits keep the running game's state. After a change to what the level holds or how its
entities are built (new data fields, a new player prefab), run `game refresh`: it rebuilds the
level and keeps the player and score.
