# Game Studio skills

Skills for the agents that build tabgame games (docs/GAMESTUDIO.md), one per role, plus
the eval that measures how cheap a model can be and still do each role's work.

| Skill | Role |
|---|---|
| `tabgame` | the API and file layout every role reads first |
| `game-master` | prompt to plan, new games, the glue in combined games, Refresh Scene |
| `game-gameplay` | movement, rules, tunables, state |
| `game-art` | prefabs.js and the palette |
| `game-sound` | sfx.js and where sounds play |
| `game-music` | music.js |
| `game-level` | setup.js |
| `game-ui` | the HUD |
| `game-errors` | compressed error digests, fixes, filters |
| `game-watcher` | watches in signals.json |

Each is a Claude Code skill (`SKILL.md` with `name` and `description`). In tabcomputer they
are installed into a game's `.claude/skills/`; anywhere else, copy the folders there.

## Scenarios

```
node skills/eval/run-scenarios.mjs [--model claude-haiku-5-5] [--only ID,...] [--tag NAME] [--no-look]
node skills/eval/run-scenarios.mjs --dry --no-look   # checks only: every turn must fail on the untouched folder
```

Ten multi-turn sessions as people use the studio (docs/GAMESTUDIO.md "Scenarios"), with the
studio's own texts and the browser checks of `games/tools/look.mjs`. Results go to
`skills/eval/results/scenarios-<tag>.jsonl`; RESULTS.md has the rounds.

## The eval

```
node skills/eval/run.mjs --models claude-haiku-5-5,claude-sonnet-5-5 [--tasks ID,...] [--trials N] [--tag NAME]
node skills/eval/run.mjs --dry      # checks only, no model: every task must fail on its untouched fixture
```

`skills/eval/tasks.mjs` holds the tasks: a role, a fixture (a preset, a combined pair, or an
empty folder), a prompt, and a check that loads the result headlessly (games/tools) and
measures what the game now does: speeds, colors, sounds played, HUD text, watches fired,
whether a new game plays. A run copies the fixture and the skills into a fresh folder and runs
`claude -p` there with Bash limited to `node`. Results go to `skills/eval/results/<tag>.jsonl`;
RESULTS.md summarizes them.
