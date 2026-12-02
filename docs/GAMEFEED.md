# Game Feed

gamefeed.tabcomputer.com (profile `gamefeed`, app `gamefeed`): tap instead of prompting. A grid of
live games and prompt cards; a person on a phone hearts what they like, turns down what they
don't, picks things to mix, and taps **New**. Claude, in the tab, builds the next generation while
they watch, and learns from the taps what to propose.

Code: `src/gamefeed/feed.ts` (the rules, pure; `tests/tests/shiro-vitest/gamefeed.test.ts`),
`src/gamefeed/builder.ts` (Claude jobs), `src/gamefeed/ideas.ts` (built-in ideas and mods),
`src/desktop/apps/gamefeed.ts` (the app). Browser check: `tests/browser/gamefeed.mjs` (desktop
and an iPhone-sized touch screen).

## A cell

- **Game**: a live game (the tabgame runtime, all on one WebGL canvas, a bot playing it). It starts
  as a copy of a template, never a black square, and Claude rebuilds it toward its idea; its folder's
  edits go into the running game, so you watch it change.
- **Prompt card**: an idea as styled text on a generated background (its colors, gradient and
  typeface come from the text). Typed prompts are cards too, marked "yours".

Taps: **♥** keep it and more like it; **👎** gone on the next New and less like it; tapping the cell
**picks** it (a green ✓ mix) to be mixed into the next generation; games also have **📌** (stays) and
**▶** (play full size, with chips and the prompt box to change it: "make it easier"). A heart is not a
pick: you can like a prompt without using it.

## New (a refresh)

The grid has whole rows, cells near square at a comfortable size (about 170 px on a phone, 300 px
on a bigger screen): 6 on a phone (2 × 3), 9 on a tablet, 12-16 on a desktop, more columns on a wide
monitor.

New keeps **at most half the grid**, so at least half of every generation is new:

1. pins (up to 4; on a phone 2, a third of the grid), oldest first;
2. then the latest hearts and typed prompts (the 4 latest typed prompts stick around, even from an
   older generation), newest first;

until half the grid is full. Thumbs-down never stays. The rest is new: about a third prompt cards
(at least one), two thirds games. About two thirds of the new games come from what was picked: the
picked games are templates in turn (two or more: the first new game combines them), the picked
prompts are ideas in turn (two or more: the first game gets them all), and a game picked with no
prompt is changed by a mod ("make it spooky"). The other third explores: liked games and presets
with fresh ideas, no template used more than twice. Picks are used up by New.

◀ ▶ go through generations (30 kept); New from an older one drops the ones after it. Folders no
generation, heart, pin or typed prompt needs any more are deleted. Everything is kept in this
browser (`~/feed/feed.json` and `~/feed/g/<id>/`).

## Claude

The builder runs Claude Code in the tab one-shot (`claude -p`, Haiku, the game-master system prompt
and skills), one job at a time (two on a desktop with 8 GB or more), in each game's folder:
"this folder is a starting point (the template): rebuild it into <idea>", with the person's taste.
A refresh also asks for 6 new ideas from the taste summary (hearts, thumbs-down, typed prompts),
which the next refreshes draw from with the built-in ones (ideas sharing words with hearts score
higher, with thumbs-down lower). Before the first sign-in the games are template copies with a little
variety (colors, numbers), each marked "waits for Claude"; New asks for the sign-in (a terminal over
the grid, once per browser). While Claude Code is still downloading on a first visit, jobs wait and
retry.

## Not yet

Kinds other than tabgame games (pictures, PDFs, music files, apps): the cells and the taste would
take them, but only games are built today; music and drawing toys are made as games.
