#!/usr/bin/env node
// Play a tabgame headlessly and print what happened (docs/GAMESTUDIO.md "Testing").
// Agents run this after every change; tests and the skill evals use it too.
//
//   node play.mjs DIR [--seconds 20] [--bot auto|wander|idle|seek:TAG|flee:TAG] [--seed 1] [--json]
//
// It prints: problems (game check), errors (compressed: same shape counted once),
// the game state, entity counts by prefab, events, sounds played, how far the
// player moved, draw calls, and how many times faster than real time it ran.
// Exit status: 0 ok, 1 problems or errors, 2 it could not load.
import { playGame } from './node.mjs';
import { report } from './report.js';

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i < 0 ? d : args[i + 1]; };
const dir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--json'));
if (!dir) { console.error('usage: node play.mjs DIR [--seconds 20] [--bot auto|wander|idle|seek:TAG|flee:TAG] [--seed 1] [--json]'); process.exit(2); }
const [botName, botTag] = opt('bot', null) ? String(opt('bot')).split(':') : [null, null];
let r;
try {
  r = await playGame(dir, { seconds: Number(opt('seconds', 20)), bot: botName, botOpts: botTag ? { tag: botTag } : {}, seed: Number(opt('seed', 1)) });
} catch (e) {
  console.error(`could not load ${dir}: ${e?.stack ?? e}`);
  process.exit(2);
}
if (args.includes('--json')) { console.log(JSON.stringify(r, null, 2)); process.exit(r.problems.length || r.errors.length ? 1 : 0); }
console.log(report(r));
process.exit(r.problems.length || r.errors.length ? 1 : 0);
