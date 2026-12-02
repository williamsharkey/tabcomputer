#!/usr/bin/env node
// The scenarios (scenarios.mjs) with a model, as the Game Studio runs them: the folder Go
// makes (presets combined, the skills, CLAUDE.md, PROMPT.md), the master agent's system
// prompt, Go's first message, follow-ups in the same session (--resume), and `game` on PATH.
// After each turn: the turn's check, `game test`, and on `look` turns and the last turn the
// browser checks (games/tools/look.mjs) with screenshots. One run at a time (8 GB rule).
//
//   node skills/eval/run-scenarios.mjs [--set first|quality] [--min-look 2.5] [--model claude-haiku-5-5] [--only a,b] [--tag NAME] [--max-turns 60] [--no-look]
// Results: skills/eval/results/scenarios-<tag>.jsonl; shots and folders in ~/dev/tc-tools/gs-scen/<tag>/.
import { spawnSync } from 'node:child_process';
import { mkdirSync, cpSync, writeFileSync, readFileSync, appendFileSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { SCENARIOS as FIRST } from './scenarios.mjs';
import { SCENARIOS as QUALITY } from './scenarios-quality.mjs';
import { openGame, playGame } from '../../games/tools/node.mjs';
import { loadPreset, writeGame } from '../../games/tools/folders.mjs';
import { combine, botFor, defaultBot } from '../../games/runtime/index.js';
import { look } from '../../games/tools/look.mjs';
import { judge } from '../../games/tools/judge.mjs';

const ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname).replace(/\/$/, '');
const GAMES = join(ROOT, 'games');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const model = opt('model', 'claude-haiku-5-5');
const only = opt('only', '') ? opt('only').split(',') : null;
const tag = opt('tag', new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-'));
const maxTurns = opt('max-turns', '60');
const noLook = args.includes('--no-look');
const SCENARIOS = opt('set', 'first') === 'quality' ? QUALITY : FIRST;
// the vision judge's overall score (1-5) a turn's screenshots need
const MIN_LOOK = Number(opt('min-look', '2.5'));
const git = (dir, line) => spawnSync('sh', ['-c', line], { cwd: dir, encoding: 'utf8' });
const work = join(homedir(), 'dev/tc-tools/gs-scen', tag);
const resultsFile = join(ROOT, 'skills/eval/results', `scenarios-${tag}.jsonl`);
mkdirSync(join(ROOT, 'skills/eval/results'), { recursive: true });

const h = {
  open: (dir) => openGame(dir, { render: false }),
  play: (dir, o = {}) => playGame(dir, { render: false, ...o }),
  file: (dir, rel) => readFileSync(join(dir, rel), 'utf8'),
  module: async (dir, rel) => (await import(`${new URL(`file://${join(dir, rel)}`).href}?e=${Date.now()}${Math.random()}`)).default,
  prefabs: async (dir) => (await import(`${new URL(`file://${join(dir, 'prefabs.js')}`).href}?e=${Date.now()}${Math.random()}`)).default,
  bot: (name, o) => botFor(name, o),
  openSeed: (dir, seed) => openGame(dir, { render: false, seed }),
  defaultBot: (game) => defaultBot(game),
};

// what the studio writes and says (games/tools/texts.js)
import { CLAUDE_MD, systemPrompt, goMessage, promptFile, UNUSED_TOOLS } from '../../games/tools/texts.js';
const SYSTEM = systemPrompt('master');
const firstMessage = goMessage;

async function makeFolder(sc, dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  if (sc.picks.length === 1) cpSync(join(GAMES, 'presets', sc.picks[0]), dir, { recursive: true });
  else if (sc.picks.length > 1) {
    const games = [];
    for (const id of sc.picks) games.push(await loadPreset(join(GAMES, 'presets', id)));
    writeGame(dir, combine(games[0], games.slice(1)).files);
  }
  sc.prep?.(dir);
  cpSync(join(ROOT, 'skills'), join(dir, '.claude/skills'), { recursive: true, filter: (p) => !/\/skills\/(eval|README\.md)/.test(p) });
  writeFileSync(join(dir, 'CLAUDE.md'), CLAUDE_MD);
}

function claude(dir, message, session) {
  const env = { ...process.env, PATH: `${join(GAMES, 'tools/bin')}:${process.env.PATH}` };
  delete env.CLAUDECODE;
  const t0 = Date.now();
  const a = ['-p', message, '--model', model, '--output-format', 'json', '--max-turns', maxTurns,
    '--append-system-prompt', SYSTEM, '--permission-mode', 'acceptEdits', '--setting-sources', 'project',
    '--allowedTools', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill', 'Bash(game:*)', 'Bash(node:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(grep:*)', 'Bash(head:*)', 'Bash(sed -n:*)',
    // the tab asks no permissions: the plain shell commands an agent reaches for, so a blocked call doesn't cost a turn here only
    'Bash(echo:*)', 'Bash(mkdir:*)', 'Bash(rm:*)', 'Bash(mv:*)', 'Bash(tail:*)', 'Bash(wc:*)', 'Bash(git:*)'];
  a.push('--disallowedTools', ...UNUSED_TOOLS);
  if (session) a.push('--resume', session);
  const r = spawnSync('claude', a, { cwd: dir, env, encoding: 'utf8', timeout: 20 * 60_000, maxBuffer: 64 * 1024 * 1024 });
  let out = {};
  try { out = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { out = { is_error: true, result: (r.stderr || r.stdout || '').slice(-300) }; }
  const u = out.usage ?? {};
  return {
    session: out.session_id ?? session, ms: Date.now() - t0, cost: out.total_cost_usd ?? 0, turns: out.num_turns ?? null,
    tokens: { in: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0 },
    reply: String(out.result ?? '').slice(0, 1200), error: out.is_error ? String(out.result ?? out.subtype).slice(0, 300) : null,
  };
}

const snapshot = (dir, to) => { rmSync(to, { recursive: true, force: true }); cpSync(dir, to, { recursive: true, filter: (p) => !/\/\.claude(\/|$)/.test(p) }); return to; };
const files = (dir) => readdirSync(dir, { recursive: true }).filter((f) => !String(f).startsWith('.') && statSync(join(dir, String(f))).isFile()).length;

const rows = [];
for (const sc of SCENARIOS.filter((s) => !only || only.includes(s.id))) {
  const dir = join(work, sc.id);
  await makeFolder(sc, dir);
  // history as the studio keeps it: a commit at the start and one per agent turn (its Stop hook), so `game undo` works
  git(dir, 'git init -q && git add -A && git commit -qm "game: start"');
  const first = snapshot(dir, `${dir}.start`);
  let session = null, sessionCost = 0;
  for (const [i, turn] of sc.turns.entries()) {
    if (i === 0) writeFileSync(join(dir, 'PROMPT.md'), promptFile(turn.say, sc.picks));
    const prev = snapshot(dir, `${dir}.before-${i + 1}`);
    // --dry: no model (the checks on the untouched folder must fail: a check that passes here checks nothing)
    const run = args.includes('--dry') ? { session: null, ms: 0, cost: 0, turns: 0, tokens: { in: 0, cacheWrite: 0, cacheRead: 0, out: 0 }, reply: '', error: null } : claude(dir, i === 0 ? firstMessage(turn.say, sc.picks) : turn.say, session);
    session = run.session;
    // a resumed session reports its running total: this turn's cost is the difference
    run.cost -= sessionCost; sessionCost += run.cost;
    git(dir, 'git add -A && (git diff --cached --quiet || git commit -qm "an agent turn")');
    let verdict;
    try { verdict = await turn.check(dir, h, { prev, first, run, history: rows.filter((r) => r.scenario === sc.id) }); } catch (e) { verdict = { pass: false, detail: `check failed: ${String(e?.message ?? e).slice(0, 240)}` }; }
    let test;
    try { const s = await h.play(dir, { seconds: 30 }); test = { ok: !s.problems.length && !s.errors.length, problems: s.problems.slice(0, 3), errors: s.errors.slice(0, 3).map((e) => e.message) }; } catch (e) { test = { ok: false, problems: [String(e.message).slice(0, 200)], errors: [] }; }
    let browser = null, look_ = null;
    if (!noLook && (turn.look || i === sc.turns.length - 1)) {
      const shots = join(work, 'shots', `${sc.id}-${i + 1}`);
      mkdirSync(shots, { recursive: true });
      try { browser = await look(dir, { shots }); } catch (e) { browser = { ok: false, checks: [{ ok: false, name: 'look ran', detail: String(e.message).slice(0, 200) }] }; }
      let goal = ''; try { goal = JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8')).goal ?? ''; } catch { /* a broken game.json: the test says so */ }
      const pics = ['desktop-start', 'desktop-play', 'phone'].map((f) => ({ label: f, path: join(shots, `${f}.png`) })).filter((p) => { try { return statSync(p.path).size > 0; } catch { return false; } });
      if (pics.length && turn.judge !== false) look_ = judge(pics, { votes: 2, goal, request: sc.turns.slice(0, i + 1).map((t) => t.say).join(' / then: ') });
    }
    const row = {
      tag, model, scenario: sc.id, turn: i + 1, pass: verdict.pass && test.ok && (browser?.ok ?? true) && (!look_ || look_.error || look_.overall >= MIN_LOOK), judge: look_, check: verdict, test, browser: browser && { ok: browser.ok, failed: browser.checks.filter((c) => !c.ok) },
      cost: run.cost, seconds: Math.round(run.ms / 1000), turns: run.turns, tokens: run.tokens, files: files(dir), error: run.error, reply: run.reply,
    };
    rows.push(row);
    appendFileSync(resultsFile, JSON.stringify(row) + '\n');
    const fails = [!verdict.pass && 'check', !test.ok && 'test', browser && !browser.ok && `look(${browser.checks.filter((c) => !c.ok).map((c) => c.name).join('; ')})`, look_ && !look_.error && look_.overall < MIN_LOOK && `judge ${look_.overall}: ${look_.issues.join('; ')}`].filter(Boolean);
    console.log(`${row.pass ? 'PASS' : 'FAIL'} ${sc.id}#${i + 1} $${run.cost.toFixed(3)} ${row.seconds}s ${run.turns ?? '?'}t ctx ${Math.round((run.tokens.in + run.tokens.cacheWrite + run.tokens.cacheRead) / 1000)}k out ${Math.round(run.tokens.out / 1000)}k | ${verdict.detail}${look_ && !look_.error ? ` | looks ${look_.overall} (see ${look_.see} contrast ${look_.contrast} hud ${look_.hud} theme ${look_.theme})` : ''}${fails.length ? ` | failed: ${fails.join(', ')}` : ''}${run.error ? ` | claude: ${run.error}` : ''}`);
  }
}
const n = rows.length, pass = rows.filter((r) => r.pass).length;
const judged = rows.filter((r) => r.judge && !r.judge.error);
const cost = rows.reduce((a, r) => a + r.cost, 0), secs = rows.reduce((a, r) => a + r.seconds, 0);
if (judged.length) console.log(`looks (vision judge, 1-5): ${(judged.reduce((a, r) => a + r.judge.overall, 0) / judged.length).toFixed(1)} average over ${judged.length} turns, ${judged.filter((r) => r.judge.overall < MIN_LOOK).length} under ${MIN_LOOK}; judging $${judged.reduce((a, r) => a + (r.judge.cost ?? 0), 0).toFixed(3)}`);
console.log(`\n${model}: ${pass}/${n} turns pass, $${cost.toFixed(2)}, ${Math.round(secs / 60)} min, ${(cost / Math.max(1, n) * 100).toFixed(1)}¢ and ${Math.round(secs / Math.max(1, n))} s per turn`);
