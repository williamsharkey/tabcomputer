#!/usr/bin/env node
// The vision judge: screenshots of a game (games/tools/look.mjs) scored as a player would see them,
// by a small model that sees only the pictures and this rubric (no Claude Code prompt, one tool: Read).
//   node games/tools/judge.mjs [--goal TEXT] [--request TEXT] [--model haiku] label=shot.png ...
// About 0.3¢ and 10 s for three shots with Haiku. skills/eval/run-scenarios.mjs grades with it.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const DIMS = {
  see: 'Can a new player tell at a glance which thing they control and where the action is? 1: a wall, a blank or near-black screen, or nothing recognisable; 3: findable with effort (tiny, far away, or lost in clutter); 5: obvious.',
  contrast: 'Do the player, the dangers and the pickups stand out from the ground and the sky? 1: too dark or washed out to make things out; 3: readable but flat or muddy; 5: clear.',
  hud: 'The text and on-screen controls: 1: cut off at the edge, overlapping, unreadable (light text on a light scene), or a wall of text; 3: readable but cramped or tiny; 5: short and clear. On a phone, also: are the touch buttons readable and clear of the HUD?',
  theme: 'Does it look like what was asked for (the request and the goal)? 1: nothing of it shows; 3: a little (a colour or one object); 5: plainly that. 3 if nothing was asked about looks.',
};
const SYSTEM = `You grade screenshots of small 3D browser games for a game studio, as a demanding player would see them.
Score each dimension from 1 to 5, using the whole range: 5 is rare, and any one problem in a dimension caps it at 3.
${Object.entries(DIMS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
- overall: the worst problem decides it. A start screen the player can't read is 1 or 2, however good the rest is.
- Judge only what a still picture shows: never mark down for motion, speed, sound or a screen that isn't in the shots.
- issues: each concrete problem a player would notice, at most 4, each under 12 words, naming the screenshot ("phone: ..."). Empty if none.
Read every screenshot with the Read tool first, then answer only with the JSON.`;
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['see', 'contrast', 'hud', 'theme', 'overall', 'issues'],
  properties: { ...Object.fromEntries(['see', 'contrast', 'hud', 'theme', 'overall'].map((k) => [k, { type: 'integer', minimum: 1, maximum: 5 }])), issues: { type: 'array', items: { type: 'string' }, maxItems: 4 } },
};

/**
 * shots: [{ label, path }] → { see, contrast, hud, theme, overall, issues, cost, ms } (or { error }).
 * votes: how many times to ask (a single verdict moves by about ±1 between runs); scores are the mean.
 */
export function judge(shots, { votes = 1, ...o } = {}) {
  const vs = Array.from({ length: votes }, () => judgeOnce(shots, o)).filter((v) => !v.error);
  if (!vs.length) return judgeOnce(shots, o);
  const mean = (k) => Math.round((vs.reduce((a, v) => a + v[k], 0) / vs.length) * 10) / 10;
  return { see: mean('see'), contrast: mean('contrast'), hud: mean('hud'), theme: mean('theme'), overall: mean('overall'), issues: vs[0].issues, cost: vs.reduce((a, v) => a + (v.cost ?? 0), 0), ms: Math.max(...vs.map((v) => v.ms)), votes: vs.length };
}

function judgeOnce(shots, { goal = '', request = '', model = 'haiku' } = {}) {
  const prompt = [
    goal && `The game's goal: ${goal}`,
    request && `What the player asked for: ${request}`,
    'Screenshots:',
    ...shots.map((s) => `- ${s.label}: ${resolve(s.path)}`),
  ].filter(Boolean).join('\n');
  const env = { ...process.env }; delete env.CLAUDECODE;
  const t0 = Date.now();
  const r = spawnSync('claude', ['-p', prompt, '--model', model, '--system-prompt', SYSTEM, '--tools', 'Read', '--allowedTools', 'Read',
    '--json-schema', JSON.stringify(SCHEMA), '--output-format', 'json', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--max-turns', '6'],
  { env, encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024, cwd: '/' });
  let out;
  try { out = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { return { error: (r.stderr || r.stdout || 'no output').slice(-300) }; }
  let v = out.structured_output;
  if (!v) { try { v = JSON.parse(String(out.result).match(/\{[\s\S]*\}/)[0]); } catch { return { error: String(out.result ?? out.subtype).slice(0, 300), cost: out.total_cost_usd }; } }
  return { ...v, cost: out.total_cost_usd ?? 0, ms: Date.now() - t0 };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const o = { goal: opt('goal') ?? '', request: opt('request') ?? '', model: opt('model') ?? 'haiku' };
  const shots = args.map((a) => { const i = a.indexOf('='); return { label: a.slice(0, i), path: a.slice(i + 1) }; });
  console.log(JSON.stringify(judge(shots, o)));
}
