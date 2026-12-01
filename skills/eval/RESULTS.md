# Skill eval results

`skills/eval/run.mjs`, 2026-12-01, on an Apple M3 (8 GB). Each run is headless Claude Code
(`claude -p`, Claude Code 2.1.333) in a fresh copy of a fixture game, Bash limited to `node`,
judged by what the game does afterwards (`skills/eval/tasks.mjs`). Raw rows:
`skills/eval/results/*.jsonl`.

## Summary

| Model | Skills | Tasks × trials | Passed | Cost | Cost per task | Median time |
|---|---|---|---:|---:|---:|---:|
| Haiku 5.5 | yes | 22 × 2 | 43/44 | $0.61 | 1.4¢ | 31 s |
| Haiku 5.5 | no | 22 × 1 | 21/22 | $0.35 | 1.6¢ | 31 s |
| Sonnet 5.5 | yes | 6 hardest × 1 | 6/6 | $1.00 | 17¢ | 20 s |
| Haiku 5.5 | yes (round 1) | 16 × 1 | 16/16* | $0.18 | 1.1¢ | 30 s |
| Sonnet 5.5 | yes (round 1) | 16 × 1 | 16/16* | $1.97 | 12¢ | 15 s |

\* Round 1 first scored 13/16 and 15/16: three checks were wrong, not the agents (an emptied
lawn ends the game and stops every rule; a square border around the lawn is a ring around it;
one sound per wave is "a distinct sound when each wave starts"). The checks were corrected and
re-run on the same outputs (`--recheck`, tag round1-recheck). No model was re-run.

## What it says

- **Haiku 5.5 is enough for every role tested**: gameplay, art, sound, music, level, UI, errors,
  watcher and master, including three new games from a one-paragraph prompt (a bee and wasps, a
  snowplow in traffic, splitting asteroids) that load, play with their bot and make progress.
  It costs 1–5¢ a task; Sonnet costs about ten times as much and passed nothing Haiku didn't.
- **The skills matter most for new games.** On edits, the existing game's code teaches the API,
  and Haiku without the skills passed 21 of 22. Its one failure was a new game with two movement
  systems, the convention combining depends on (exactly one). With the skills, all six new
  games followed the conventions.
- Haiku's one failure with skills: it showed lost crops as "trampled: 1" where the check looks
  for the word "lost". The crop was destroyed and counted; that's a strict check, not a broken game.
- The suite no longer separates the models. Next: tasks across several turns of one session,
  larger features (a boss with phases, a level editor), and quality judged from screenshots, to
  find where Haiku stops being enough.

## Tasks

| Task | Role | Fixture | What the check measures |
|---|---|---|---|
| gp-faster | gameplay | mower | driving speed 7.5 m/s, boost still 9 |
| gp-dash | gameplay | horde | shift: 3× speed for 0.2 s, once a second, a sound |
| gp-coins | gameplay | mower | 10 coins, +5 each, collected by a bot |
| gp-faster-waves | gameplay | horde | zombie speed ×1.25 per wave (wave 3 / wave 1 = 1.56) |
| gp-boss | gameplay | horde | a boss with ≥10 hp at wave 3, none before, worth 10 |
| art-purple | art | horde | zombie body hue 255–330°, 1.3–1.8× taller |
| art-night | art | horde | ground and sky lightness < 0.25, gems glow |
| art-candy | art | mower | ≥5 pastel palette colors, the mower's main body round |
| snd-wave | sound | horde | 2–4 plays of new sounds in 45 s (waves at 20 s, 40 s) |
| snd-mow | sound | mower | mow sound lower and longer |
| mus-intense | music | mower | 150 bpm, a hat on every drum step |
| mus-calm | music | horde | ~85 bpm, pad and bell, no drums, A minor |
| lvl-ring | level | mower | 12 rocks outside the lawn, no gap over 90° around it |
| ui-wave | ui | horde | zombies alive on the HUD, a WAVE N message |
| err-fix | errors | horde + 1 bug | no errors, shooting kills again |
| err-multi | errors | horde + 3 bugs | no errors, kills, gems, the wave on the HUD |
| watch-hp | watcher | horde | both watches fire in 60 s |
| master-glue | master | mower + horde | the mower kills a zombie it drives over, +3 |
| master-trample | master | plot + horde | a zombie destroys a crop; the HUD counts lost crops |
| master-new, -plow, -rocks | master | empty folder | the new game loads, plays with its bot, makes progress, one movement system |
