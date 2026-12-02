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

## Scenarios (2026-12-01): ten studio sessions, 13 turns

`run-scenarios.mjs` (docs/GAMESTUDIO.md "Scenarios"), one trial per round, Claude Code 2.1.316.
Pass counts are after the harness fixes below were applied to every round's folders (regraded
with no model). Cost is per turn (a resumed session reports its running total; subtracted).
Context is every token the model read across all its calls.

| Round | Model | Pass | Cost | Time | Model calls | Context | Reply |
|---|---|---|---|---|---|---|---|
| baseline: skills as shipped | Haiku 5.5 | 12/13 | $0.40 | 17.9 min | 367 | 10.0M | 1137 chars |
| 1: game info, end screen, controls, one test command, habits | Haiku 5.5 | 13/13 | $0.28 | 14.7 min | 301 | 7.1M | 797 |
| 2: unused tools dropped (−15% per call), reply by example | Haiku 5.5 | 12/13 | $0.31 | 16.0 min | 289 | 5.9M | 670 |
| 3: start-view warnings in game test | Haiku 5.5 | 12/13 | $0.38 | 16.9 min | 302 | 8.3M | 710 |
| 4: the end reason is the headline | Haiku 5.5 | 13/13* | $0.34 | 15.4 min | 283 | 5.9M | 607 |
| 4, the five hardest turns | Sonnet 5.5 | 4/5 | $1.71 | 9.1 min | 162 | 3.4M | 757 |

\* with the first-person lantern (runtime), which made round 4's dark maze readable; the agent's files are unchanged.

The real failures, and what fixed them:
- baseline lighthouse: no stock bot can aim a beam, so `game test` showed nothing happening → `bot.js`.
- round 2 maze: the player started facing a wall → `game test` reports the start view and warns.
- round 3 bricks: "GAME OVER" asked for, the game ended with "out of balls" → the skill says the reason is the headline.
- round 4 maze: a near-black corridor → a lantern at the eye for `fps` cameras.

Haiku 5.5 does every scenario; on the five hardest turns Sonnet 5.5 cost 7× as much ($1.71 vs
about $0.25) for the same result (its one miss: the lighthouse's rules in a single system file).
Follow-ups ("faster zombies", "on my phone", "too hard") cost 0.3–3¢ and take 9–15 s. Most of a
round's cost and its variance is the two new-game builds (Mole Daddy, Lighthouse): 40–60% of it.

Harness bugs found on the way (each made a check wrong, not a model): Node's module cache gave a
second turn's check the first turn's code (`node.mjs` now opens fresh modules); four checks
measured the wrong thing (zombie speed after a 60 s timer stopped them, a heartbeat compared
with a bot that never got far, a door tested by standing in the exit, a sound named `lub`);
`--dry` makes every check fail on the untouched folder first.

Per-call context: Claude Code's own prompt and tools are about 17.7k tokens of the 20.8k a call
reads before any game file (measured with a one-word reply); the game's CLAUDE.md and skill list
are under 1k. So the levers are fewer calls (`game info` instead of reading every file, one
test per step) and fewer tools, not shorter skills.

## In a real tab (2026-12-02): where a player's wait goes

One follow-up ("too hard, make it easier") on a copy of a player's Mole Daddy, run with `claude -p`
inside the tab over the remote probe. The tools cost almost nothing there: `game test .` 70 ms,
`game info .` 37 ms; Claude Code outside the model calls about 0.9 s per turn. The wait is the model.

| Model | Skills | Time | Model time | Calls | Cost |
|---|---|---|---|---|---|
| Opus 5.5 (the account default the studio used) | as the game was made (old) | 40.7 s | 33.4 s | 11 | $0.43 |
| Opus 5.5 | current | 17.0 s | 16.1 s | 8 | $0.33 |
| Sonnet 5.5 | current | 9.1 s | 8.4 s | 8 | $0.17 |
| Haiku 5.5 | current | 11.5 s | 10.6 s | 10 | $0.011 |

All four made the game easier with tunables (Opus on old skills also added a rule). So the studio
now starts agents with `--model haiku` (texts.js `MODEL`), refreshes a game's skills when it starts
an agent (games kept the skills of the day they were made, which named a script not in the tab),
and puts the reply rule in the system prompt: every model answered with a bulleted list when only
the skills asked for 1–3 sentences.

## Quality scenarios (2026-12-02): eight sessions, 14 turns, with a vision judge

`run-scenarios.mjs --set quality` (skills/eval/scenarios-quality.mjs). Each turn's last screenshots
go to the vision judge (games/tools/judge.mjs: Haiku sees the pictures and a rubric, scores 1-5 for
finding the player, contrast, HUD and theme; two votes averaged, a turn needs 2.5). The judge agreed
with hand labels on 14 of 15 earlier shots; one verdict moves by about ±1 between runs.

| Round | Pass | Cost | Time | Looks (avg) |
|---|---|---|---|---|
| 1: as shipped in Build 1055, plus g.fx and game undo | 9/14 | $0.15 | 9 min | 2.8 |
| 2: runtime look fixes (below), fairer regrowth check | 12/14 | $0.15 | 7 min | 3.1 |
| 3: two skill rules, the two failing scenarios only | 2/2 (cant-do's look exempt) | $0.02 | 1 min | |

Round 1 → 2, all in the runtime and presets, so every game gets them: the HUD and messages on a
dark card (white text on pale skies), the keys card in a corner (it covered the scene), a ring under
the player (the judge's most common complaint: "the player is small and hard to spot"), a steeper
follow camera on a tall phone view (less empty sky), no "press R" on touch screens, bigger g.fx
sparks, brighter palettes for crawl, horde, mower and towers. Round 2 → 3, skills: every new rule
emits an event; what the studio can't do (online play, servers, uploads) is said in one sentence
with the nearest thing it can do, never offered.

The presets judged alone average 2.95 (20 games); small players, muddy palettes and far cameras
are what is left.

## Starter games as games and as ingredients (2026-12-02)

`games/tools/ingredients.mjs` combines every ordered pair of the 20 presets (380, as Go does) and
plays each for 20 s: does it run clean, and do the added game's own rules still do something (one
of its events happens, with the default bot or one that goes for its things)? The presets were
reworked for that (find their own things by prefab name, keep rules in gameplay systems, add to the
shared score): 238 → 330 of 380 pairs where the added rules act, 380/380 clean. Left: timers in an
added game end the whole combination; kart, hop and crates rely on their own level layout.

Looks: a pass with the studio's own pipeline (judge issues → the Haiku art agent → keep only if
prefab radius, tags, data, systems and setup are untouched, `game test` is clean and the judge
scores ≥ 0.5 higher; ~$0.60 for 20 presets): blocks, crates, flock, horde, kart, mower 3–3.5 → 4,
tilt 3 → 3.5. By hand: the end card no longer wraps after half the screen width (sumo 2.5 → 3),
no player ring on a paddle (bricks 3 → 4), first person: the eye a little behind the body's middle,
the lantern behind the eye (a near wall was washed out to one flat color), crawl's sky dark; look
turns a first-person player back after its key test. Kart and tilt cap speed: the cap follows
`p.data.boost`, so an agent's boost is not clipped (kart-phone: boost 43.9 → 64.6 m in 4 s).
The 20 presets judged alone: 2.95 → 3.20 (one vote each; 7 at 4, crawl the only one under 3).

| Set | Pass | Cost | Time | Looks (avg) |
|---|---|---|---|---|
| first (10 sessions) | 10/13 (+kart-phone after the boost cap) | $0.30 | 16 min | 3.0 |
| quality (8 sessions) | 13/14 | $0.14 | 7 min | 3.1 |

Still failing: key-maze's look (a first-person maze, judged on stills: walls fill the view),
candy-towers' theme (Haiku's lollipops are cylinders), long-session's sixth turn (two boosts after
"add a turbo on shift" to a game with a space boost; it toned down the other one).

## Faster agents, fewer traps (2026-12-02, after Build 1057)

Transcripts of the slow sessions (lighthouse 316 s / 53 turns, key-maze 150 s / 58, mole-daddy
222 s / 54) showed where turns went: debugging a bot until it wins (key-maze wrote a path-finding
bot.js to prove a 3-key lock), `; echo $?` and pipes after `game test`, re-reading files it had
just `cat`ed, a music track one step off a bar (a problem, so two more test runs). Changes: the
skill says a test is a check, not a goal (the bot needn't win; never debug a bot to reach a rule),
`game test` ends with a verdict line (`OK (exit 0)` / `FAILED`), Read rather than cat, independent
tool calls in one message; music that isn't whole bars is padded with rests (no problem);
`--bot bot.js` is the game's own bot. The eval allows the plain shell commands the tab allows.
Runtime: a combined game keeps one clock (the base's; an added game's timer.js is left out), kart's
next gate is big and pulsing, putt is a fixed view of the whole green, rings and planes tipped
flat by hand are drawn flat (7 presets had goals standing on edge, invisible from above), `game
test` warns when a player, danger, pickup or goal blends into the ground (hop's spikes, plot's
farmer), and the grid of games picks columns so tiles are roughly square on any screen.

| Set | Before (final) | r2 | r3 |
|---|---|---|---|
| first: pass, cost, time | 10/13, $0.30, 16 min, 74 s/turn | 12/13, $0.20, 12 min, 54 s/turn | 11/13 (brick-hud: the check read "1:27" as no number; fixed), $0.29 (mole-daddy alone $0.12) |
| quality: pass, cost, time | 13/14, $0.14, 7 min | 14/14, $0.13, 7 min | 14/14, $0.14, 7 min |

Presets judged alone: 3.20 → 3.25. Key-maze's look stays the one judge failure (first-person stills).
