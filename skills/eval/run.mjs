#!/usr/bin/env node
// Skill evals (skills/README.md): run each task with a model through headless
// Claude Code, then check what the game does. One run at a time (8 GB rule).
//
//   node skills/eval/run.mjs [--models claude-haiku-5-5,claude-sonnet-5-5] [--tasks gp-faster,art-purple] [--trials 1] [--tag NAME] [--max-turns 40]
//
// Each run: a fresh folder in ~/dev/tc-tools/gs-eval/<tag>/ with the fixture game, the
// tabgame skill and the role's skill in .claude/skills/, then
//   claude -p "<task> ..." --model M --output-format json --allowedTools Read Edit Write Glob Grep Skill "Bash(game:*)" "Bash(node:*)"
// Results append to skills/eval/results/<tag>.jsonl; a summary table prints at the end.
import { spawnSync } from 'node:child_process';
import { mkdirSync, cpSync, writeFileSync, readFileSync, appendFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { TASKS } from './tasks.mjs';
import { openGame, playGame } from '../../games/tools/node.mjs';
import { loadPreset, writeGame } from '../../games/tools/folders.mjs';
import { combine, botFor } from '../../games/runtime/index.js';

const ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname).replace(/\/$/, '');
const GAMES = join(ROOT, 'games');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const models = opt('models', 'claude-haiku-5-5').split(',');
const only = opt('tasks', '') ? opt('tasks').split(',') : null;
const trials = Number(opt('trials', 1));
const tag = opt('tag', new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-'));
const maxTurns = opt('max-turns', '40');
const noSkills = args.includes('--no-skills');
const recheck = opt('recheck', null);
const work = join(homedir(), 'dev/tc-tools/gs-eval', tag);
const results = join(ROOT, 'skills/eval/results');
mkdirSync(results, { recursive: true });

const helpers = {
  open: (dir) => openGame(dir, { render: false }),
  play: (dir, o = {}) => playGame(dir, { render: false, ...o }),
  file: (dir, rel) => readFileSync(join(dir, rel), 'utf8'),
  module: async (dir, rel) => (await import(`${new URL(`file://${join(dir, rel)}`).href}?e=${Date.now()}`)).default,
  prefabs: async (dir) => (await import(`${new URL(`file://${join(dir, 'prefabs.js')}`).href}?e=${Date.now()}`)).default,
  bot: (name, o) => botFor(name, o),
};

async function fixture(task, dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  if (task.fixture === 'empty') return null;
  if (task.fixture.startsWith('combined:')) {
    const ids = task.fixture.slice(9).split('+');
    const games = [];
    for (const id of ids) games.push(await loadPreset(join(GAMES, 'presets', id)));
    writeGame(dir, combine(games[0], games.slice(1)).files);
    return loadPreset(dir);
  }
  cpSync(join(GAMES, 'presets', task.fixture), dir, { recursive: true });
  return loadPreset(dir);
}

function installSkills(dir, role) {
  const want = ['tabgame', role, ...(role === 'game-master' ? ['game-gameplay', 'game-art', 'game-sound', 'game-music', 'game-level', 'game-ui'] : [])];
  for (const s of new Set(want)) cpSync(join(ROOT, 'skills', s), join(dir, '.claude/skills', s), { recursive: true });
}

function runClaude(dir, model, prompt) {
  const env = { ...process.env, TABGAME: GAMES, PATH: `${join(GAMES, 'tools/bin')}:${process.env.PATH}` };
  delete env.CLAUDECODE;
  const t0 = Date.now();
  const r = spawnSync('claude', ['-p', prompt, '--model', model, '--output-format', 'json', '--max-turns', maxTurns,
    '--permission-mode', 'acceptEdits', '--setting-sources', 'project',
    '--allowedTools', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill', 'Bash(game:*)', 'Bash(node:*)'],
  { cwd: dir, env, encoding: 'utf8', timeout: 15 * 60_000, maxBuffer: 64 * 1024 * 1024 });
  let out = {};
  try { out = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { out = { is_error: true, result: (r.stderr || r.stdout || '').slice(-400) }; }
  return { ms: Date.now() - t0, cost: out.total_cost_usd ?? 0, turns: out.num_turns ?? null, error: out.is_error ? String(out.result ?? out.subtype).slice(0, 300) : null, subtype: out.subtype };
}

const rows = [];
for (const task of TASKS.filter((t) => !only || only.includes(t.id))) {
  for (const model of models) {
    for (let trial = 1; trial <= trials; trial++) {
      const dir = join(work, `${task.id}-${model.replace(/^claude-/, '')}-${trial}`);
      // --recheck TAG: the checks again on that round's folders (no model, no fixture)
      const from = recheck ? join(homedir(), 'dev/tc-tools/gs-eval', recheck, `${task.id}-${model.replace(/^claude-/, '')}-${trial}${noSkills ? '-noskills' : ''}`) : null;
      if (recheck && !existsSync(from)) continue;
      const workDir = from ?? dir + (noSkills ? '-noskills' : '');
      const base = recheck ? await loadPreset(join(GAMES, 'presets', task.fixture.replace(/^combined:([^+]+).*$/, '$1') === 'empty' ? 'mower' : task.fixture.replace(/^combined:([^+]+).*$/, '$1'))) : await fixture(task, workDir);
      if (!recheck) { task.prep?.(workDir); if (!noSkills) installSkills(workDir, task.role); }
      const prompt = noSkills
        ? `${task.prompt}\n\nThis folder is a three.js game that runs on the tabgame runtime${task.fixture === 'empty' ? ' — it is empty: create the game' : ''}. Test your change with: node $TABGAME/tools/play.mjs .`
        : `${task.prompt}\n\nThis folder is a tabgame game (three.js, tabcomputer's Game Studio)${task.fixture === 'empty' ? ' — it is empty: create the game' : ''}. Use the tabgame skill and the ${task.role} skill. Test your change with: game test .`;
      const run = args.includes('--dry') || recheck ? { ms: 0, cost: 0, turns: 0, error: null } : runClaude(workDir, model, prompt);
      let verdict;
      try { verdict = await task.check(workDir, helpers, base); } catch (err) { verdict = { pass: false, detail: `check failed: ${String(err?.message ?? err).slice(0, 300)}` }; }
      const row = { tag, task: task.id, role: task.role, model, skills: !noSkills, trial, pass: verdict.pass, detail: verdict.detail, cost: run.cost, turns: run.turns, seconds: Math.round(run.ms / 1000), error: run.error, dir: workDir };
      rows.push(row);
      appendFileSync(join(results, `${tag}.jsonl`), JSON.stringify(row) + '\n');
      console.log(`${verdict.pass ? 'PASS' : 'FAIL'} ${task.id} ${model} #${trial}  $${row.cost.toFixed(3)} ${row.turns ?? '?'} turns ${row.seconds}s  ${verdict.detail}${run.error ? `  [claude: ${run.error}]` : ''}`);
    }
  }
}

// summary
const by = {};
for (const r of rows) { const k = r.model; by[k] ??= { pass: 0, n: 0, cost: 0, secs: 0 }; by[k].n++; by[k].pass += r.pass ? 1 : 0; by[k].cost += r.cost; by[k].secs += r.seconds; }
console.log('\nmodel                     pass      cost      time');
for (const [m, v] of Object.entries(by)) console.log(`${m.padEnd(25)} ${`${v.pass}/${v.n}`.padEnd(9)} $${v.cost.toFixed(2).padEnd(8)} ${Math.round(v.secs / 60)} min`);
void existsSync; void writeFileSync;
