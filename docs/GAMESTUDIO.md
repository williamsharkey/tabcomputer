# Game Studio

Game Studio makes three.js games in tabcomputer with agents, live: the game keeps running
while you or Claude Code edit it, a wall of presets combines into a new game from a prompt,
and tile mode breeds variants. `game` in the shell and the Game Studio window (dock, or `game`)
are two faces of the same thing.

```
game                         the Game Studio: the wall of presets
game new [PRESET] [DIR]      a game from a preset (game new --list), with the agents' skills
game combine OUT A B [C...]  combine presets or folders; A is the base
game open [DIR]              run it live: saving any of its files updates the running game
game test [DIR]              play it headlessly with a bot and report; exit 0 = no problems, no errors
game refresh [--keep player] Refresh Scene: rebuild the level, keep the named tags and the score
game state|errors|signals|edits, game shot [FILE], game pause|resume|step [N]
game commit [-m MSG]         commit the folder (each agent turn does this by itself)
game publish [NAME]          a GitHub repository with the game playable on GitHub Pages
```

## The parts

| Part | Where | What it is |
|---|---|---|
| The runtime (tabgame) | `games/runtime/` | Plain ES modules. The world, entities, the keyed setup diff, fixed-step loop, input as named actions, audio (sounds as numbers, music as step patterns), HUD, signals, rendering on three.js, the stage (one WebGL context for many games), loading, combining and mutation. Served at `/games/runtime/`, bundled into the tab, and copied into published games. |
| Presets | `games/presets/<id>/` | 20 small games (each at most ~150 lines of JS and 8 systems), each one mechanic. `games/presets/index.json` lists them and their files. |
| Headless tools | `games/tools/` | `play.mjs` (play a game in Node and report), `combine.mjs`, `node.mjs` (linkedom for the HUD, `fake-gl.js`: a recording WebGL2 context, so three.js renders with no GPU and draw calls can be counted). |
| In the tab | `src/gamestudio/studio.ts`, `src/commands/game.ts`, `src/desktop/apps/gamestudio.ts` | Games are folders in tabcomputer's files; they run in the page as in-memory modules (no server, no bundler); a file change goes straight into the running game. |
| Skills | `skills/` | One Claude Code skill per role, and the eval that measures which model each role needs (skills/README.md, skills/eval/RESULTS.md). |

## A game is a folder

`game.json` (title, goal, camera rig, inputs as named actions, tunables, starting state, the
list of systems, the bot that plays it), `prefabs.js` (art as shapes and palette colors),
`setup.js` (the level, every spawn keyed), `systems/move/*.js` (one movement scheme),
`systems/gameplay/*.js` (rules), `systems/ui/*.js` (the HUD), `sfx.js`, `music.js`,
`style.json` (eight palette colors with fixed meanings: ground, foliage, light, player, danger,
dark, pickup, sky), and optionally `signals.json` (watches and filters) and `bot.js` (how the
game plays itself, for games no stock bot can play: `game test` and the wall use it). Every
system is `export default function name(g, dt)`. `skills/tabgame/SKILL.md` is the full reference.

`game info` prints a folder in about 20 lines (`games/tools/info.js`): inputs, tunables, state,
every system with its first comment line, prefabs with their tags, what the level holds. Agents
read it instead of opening every file; combining keeps each system's own first comment.

## What every game gets

The runtime draws what games used to each write for themselves (`games/runtime/controls.js`):

- **Controls** from game.json `inputs` (labels from `labels`, else the action's name): a card
  with the goal and the keys at the start (H shows it again; it fades once the player moves),
  and on a touch screen a stick per axis action and a big button per button action, through
  `Input.virtual`, so systems see the same `axis()` and `held()`. The studio, published pages
  and `look.mjs` use it.
- **The end screen**: `g.end(reason)` shows the reason, the score and the best score (kept in
  `g.saved.best`), and Play again (R on a keyboard).
- **`g.saved`**: values kept across restarts and, through the host's store (localStorage),
  reloads.
- **A first look**: `game test` says what the camera sees at the start, by casting rays over the
  view (no GPU needed): `view at the start: ground 82% · sky 12% · stone 3%`, with a WARNING when
  something is right in front of the camera (a player facing a wall), the player is outside the
  view, or a camera looking out sees only sky.
- **A lantern** at the eye for `fps` cameras (`camera.lamp`, default 6; 0 turns it off), so a
  dim corridor reads near to far.
- **A tall view**: a portrait phone widens the camera's field of view (up to 100°) so the level
  keeps the width a 4:3 view sees; the HUD wraps.

## Editing keeps the game running

The runtime owns the world, so a module swap never loses it. Each change takes the lightest
update that works, and the window shows which ("last edit systems/gameplay/mow.js: system 0.4 ms"):

| Change | Update |
|---|---|
| a tunable in game.json | values replaced in place |
| a system | its function swapped; the old one kept for a revert |
| prefabs.js | meshes of the changed prefabs rebuilt; entities keep position and data |
| setup.js | the keyed diff: a spawn you changed moves; one you didn't keeps where play left it; a removed key goes; things play removed (mowed grass) stay removed unless you changed their line |
| style.json | materials recolored |
| sfx.js, music.js | replaced; new music starts on the next bar |
| signals.json | watches and filters replaced |

A system that throws twice within a second is reverted to its previous version (or turned
off if it has none), and the error goes to Signals. **Refresh Scene** (button, `game refresh`)
rebuilds the level from setup.js and keeps the player and the score (`--keep TAGS`): for
changes too big to merge. When a game ends it says so and **R** starts it over (`game.restart()`:
the level from setup.js, the state from game.json, time zero).

## The wall, combining and tiles

The wall runs every preset at once in one WebGL context (browsers allow about 16 per page);
hover plays a tile, click picks up to three (the first is the base). **Go** copies or combines
them into `~/games/<name>` (named from the prompt's words) and starts playing it; with a prompt,
the prompt is saved as `PROMPT.md` and the master agent starts on it.

Loading doesn't jank: the stage reserves every spot first (`Stage.reserve`), the files download
in parallel, games are built one per frame with their shaders compiled off the frame
(`compileAsync`), and each takes its own spot; a spot still loading shows its game's name.

game.tabcomputer.com opens the studio full screen over the desktop (the gamestudio profile's
`start.full`); **Desktop** leaves full screen, showing the desktop behind it, and **Full screen**
goes back. tabcomputer.com is the desktop on its own (also at desktop.tabcomputer.com and os.tabcomputer.com).

Combining (`games/runtime/combine.js`) needs no model: the base's movement, camera, level and
HUD; the others' gameplay and HUD systems (renamed `<id>-<name>.js`), prefabs (not a second
player or ground), sounds, tunables and state; their levels as functions in one setup.js.
Conflicts keep the base's and are listed in `game.json` `combined.conflicts` for the agent,
whose job is the glue the prompt asks for.

Tiles (`games/runtime/mutate.js`): 4–16 variants. Pinned tiles stay; promoted ones are the
parents (two or more also get a cross, a combine); trashed ones go. Cheap variants change data
only (tunables, palette, sounds, music) and cost no model call; each is played headlessly for
10 s, and one that plays like a tile already on the grid (a fingerprint of score, travel,
entities, events, sounds) is made again.

## Agents

` (backtick) opens the agents beside the game (the game keeps its own column and its keys when
you click it): one terminal per role (master, gameplay, art, sound, music, level, ui, errors,
watcher), each running Claude Code on the page with its role's skill and the files it owns.
Messages for an agent (the prompt from Go, Ask, Send errors, Publish) wait in a queue until its
screen shows Claude at its input, so a first-run sign-in doesn't swallow them; first-run screens
with nothing to decide (text style, "Login successful", security notes, trusting the game's
folder) get their Enter. The toolbar says what the agents are doing: starting, waiting for a
sign-in, working (with the live edits so far), or done. On a device with 8 GB or less, at most two run at once (the least
recently used one closes). Each turn ends with a commit (a Stop hook running `game commit
--turn`), so the game's history is the agents' turns.

## Signals

Agents never see raw events (`games/runtime/signals.js`). Errors and warnings become templates
(numbers, ids and quoted text replaced by slots) keyed with the top stack frames: 1000 errors
of one shape are one line with a count and what varied. A new shape and anything fatal go out at
once; the rest in digests at most every 2 s. Filters (`signals.json`, written by the errors
agent) count, drop, sample or escalate, and report what they caught at most every 10 s; they
can never hide a new shape or a fatal error, and they expire. Watches (also `signals.json`,
written by the watcher agent) read a value each step (`state.hp`, `count:enemy`, `player.y`)
and fire on an edge, a change or an interval, with a cooldown. The Signals drawer shows all of
it; "Send errors to the Errors agent" types the digest into that agent's terminal.

## Testing

Four tiers, cheapest first:

| Tier | Where | Covers |
|---|---|---|
| 0 | Node (vitest) | the world, merge rule, signals, combining, mutation, the batch plan |
| 1 | linkedom | the HUD as DOM text |
| 2 | Node + `fake-gl.js` | three.js rendering every frame against a recording WebGL2 context: draw calls, triangles, programs |
| 3 | Chrome | the window, real pixels, frame times, the wall's memory |

`tests/tests/shiro-vitest/gamestudio-*.test.ts` run tiers 0–2: every preset plays with its bot,
edits keep state, replays are exact, every pair of presets combines and runs. A headless run
plays at several hundred to two thousand times real time. `tests/browser/gamestudio.mjs` is
tier 3, and `node games/tools/look.mjs DIR [--out SHOTS]` is tier 3 for one game: Chrome at
desktop and phone sizes, screenshots, and what a person would notice (it draws, the keys and the
touch stick move or turn the player, the buttons press, nothing scrolls, the HUD is clear of the
controls).

## Scenarios: what people ask, played by a model

`skills/eval/scenarios.mjs` holds ten things people do in the studio (a zombie lawnmower from
two presets, Mole Daddy from three and then "too hard", a no-lose game for a 5-year-old, kart
drift and then "on my phone", a candy restyle that must not change the rules, tense music with a
proximity heartbeat, a freeze to fix, a key-and-door maze, a timer/best/GAME OVER HUD, a new
game from one sentence). `skills/eval/run-scenarios.mjs` plays them as the studio does: the
folder Go makes, the same CLAUDE.md, PROMPT.md, system prompt and first message
(`games/tools/texts.js`, shared with the studio), follow-ups in the same session, and `game` on
the PATH (`games/tools/bin/game`). Each turn is checked by what the game does, by `game test`,
and on the last turn by `look.mjs`; cost, time, model calls and context are recorded.
`--dry` runs the checks on the untouched folders, where every one must fail.
