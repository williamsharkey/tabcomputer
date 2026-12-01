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
const lines = [];
lines.push(`${r.id}: ${r.t}s of game time, ${r.simSpeed}× real time${r.over ? `, ended: ${r.over}` : ''}`);
if (r.problems.length) lines.push(`PROBLEMS (${r.problems.length}):\n  ${r.problems.join('\n  ')}`);
if (r.errors.length) lines.push(`ERRORS (${r.errors.length} kinds):\n  ${r.errors.map((e) => `×${e.count} ${e.message}${e.where ? ` @ ${e.where}` : ''}`).join('\n  ')}`);
if (r.quarantined.length) lines.push(`turned off: ${r.quarantined.join(', ')}`);
lines.push(`state: ${JSON.stringify(r.state)}`);
lines.push(`entities: ${JSON.stringify(r.entities)}`);
lines.push(`events: ${JSON.stringify(r.events)}   sounds: ${JSON.stringify(r.sfx)}`);
lines.push(`player: ${JSON.stringify(r.player)}, moved ${r.travel}   hud: ${JSON.stringify(r.hud)}`);
if (r.draws !== null) lines.push(`render: ${r.render.meshes} meshes, ${r.render.triangles} triangles, ${r.draws} draw calls total, ${r.programs} shader programs`);
console.log(lines.join('\n'));
process.exit(r.problems.length || r.errors.length ? 1 : 0);
