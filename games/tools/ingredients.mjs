#!/usr/bin/env node
// How good the presets are as ingredients (docs/GAMESTUDIO.md "Presets"): every ordered pair
// combined (as Go does) and played headless, plus each preset's own hygiene.
//   node games/tools/ingredients.mjs [--seconds 20] [--json OUT] [ids...]
// Per pair: errors, check problems, quarantined systems, and whether the added game's rules still
// do something (one of its own events happens). Per preset: systems without a first-line comment,
// gameplay systems that never emit, tags outside the shared set, numbers in systems that aren't tunables.
import { readdirSync, readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadPreset, writeGame } from './folders.mjs';
import { combine } from '../runtime/combine.js';
import { playGame } from './node.mjs';

const PRESETS = decodeURIComponent(new URL('../presets/', import.meta.url).pathname);
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args.splice(i, 2)[1]; };
const seconds = Number(opt('seconds', '20'));
const jsonOut = opt('json');
const SHARED = new Set(['player', 'enemy', 'pickup', 'goal', 'solid', 'hazard', 'projectile', 'ground']);
const all = readdirSync(PRESETS).filter((d) => existsSync(join(PRESETS, d, 'game.json'))).sort();
const ids = args.length ? args : all;

/** One preset's own hygiene */
async function hygiene(id) {
  const dir = join(PRESETS, id);
  const m = JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8'));
  const out = { uncommented: [], silent: [], ownTags: new Set(), literals: [] };
  for (const rel of m.systems ?? []) {
    const text = readFileSync(join(dir, rel), 'utf8');
    if (!/^\s*\/\//.test(text)) out.uncommented.push(rel);
    if (rel.includes('/gameplay/') && !/\.emit\(/.test(text) && !/\.end\(/.test(text)) out.silent.push(rel);
    for (const [, t] of text.matchAll(/\.(?:all|each|first|count|nearest|near|touching)\([^'"]*['"]([\w-]+)['"]/g)) if (!SHARED.has(t)) out.ownTags.add(t);
    // numbers a person might tweak, written into the rules (not 0, 1, 2, -1, 0.5, angles or indexes)
    const body = text.replace(/\/\/.*$/gm, '').replace(/(['"`]).*?\1/g, '');
    for (const [n] of body.matchAll(/(?<![\w.])\d+\.?\d*(?![\w])/g)) if (!['0', '1', '2', '0.5', '60', '100', '3'].includes(n)) out.literals.push(`${rel.split('/').pop()}:${n}`);
  }
  const prefabs = (await import(`${new URL(`file://${join(dir, 'prefabs.js')}`).href}?h=${Date.now()}`)).default;
  for (const p of Object.values(prefabs)) for (const t of p.tags ?? []) if (!SHARED.has(t)) out.ownTags.add(t);
  return { ...out, ownTags: [...out.ownTags] };
}

const solo = {}, loaded = {};
for (const id of all) {
  loaded[id] = await loadPreset(join(PRESETS, id));
  const s = await playGame(join(PRESETS, id), { seconds, render: false });
  solo[id] = { events: Object.keys(s.events).filter((e) => e !== 'over'), errors: s.errors.length };
}

const pairs = [];
const tmp = mkdtempSync(join(tmpdir(), 'tg-ingr-'));
for (const base of all) for (const other of ids) {
  if (base === other) continue;
  const dir = join(tmp, `${base}+${other}`);
  let row = { base, other };
  try {
    const r = combine(loaded[base], [loaded[other]]);
    writeGame(dir, r.files);
    const s = await playGame(dir, { seconds, render: false });
    const own = solo[other].events;
    let acts = !own.length || own.some((e) => s.events[e]);
    // the default bot goes for pickups and goals: when the added game's rules did nothing, a player who
    // goes to its things (each of its own tags) gets a turn before it counts as doing nothing
    const tags = [...new Set(Object.values(loaded[other].prefabs).flatMap((p) => p.tags ?? []).filter((t) => !['player', 'ground', 'solid'].includes(t)))];
    for (const t of tags.slice(0, 4)) {
      if (acts) break;
      const s2 = await playGame(dir, { seconds, render: false, bot: `seek:${t}` });
      acts = own.some((e) => s2.events[e]);
    }
    row = { ...row, errors: s.errors.map((e) => `${e.message}`.slice(0, 120)), problems: s.problems.map((p) => String(p.message ?? p).slice(0, 120)), quarantined: s.quarantined,
      contributes: acts, events: Object.keys(s.events).length, conflicts: r.conflicts.length };
  } catch (e) { row = { ...row, errors: [`combine/load: ${String(e.message).slice(0, 160)}`], problems: [], quarantined: [], contributes: false }; }
  rmSync(dir, { recursive: true, force: true });
  pairs.push(row);
}
rmSync(tmp, { recursive: true, force: true });

const report = [];
for (const id of ids) {
  const asOther = pairs.filter((p) => p.other === id);
  const broken = asOther.filter((p) => p.errors.length || p.problems.length || p.quarantined.length);
  const dead = asOther.filter((p) => !p.contributes);
  const h = await hygiene(id);
  report.push({ id, broken: broken.length, dead: dead.length, of: asOther.length, solo: solo[id], ...h,
    sampleBroken: broken.slice(0, 3).map((p) => `${p.base}+${id}: ${[...p.errors, ...p.problems, ...p.quarantined.map((q) => `off ${q}`)][0]}`),
    deadIn: dead.map((p) => p.base) });
}
for (const r of report) {
  console.log(`${r.id.padEnd(7)} as an ingredient: ${r.of - r.broken}/${r.of} clean, ${r.of - r.dead}/${r.of} its rules still act | solo events ${r.solo.events.length}${r.solo.errors ? ` ERRORS ${r.solo.errors}` : ''} | uncommented ${r.uncommented.length}, silent ${r.silent.length}, own tags ${r.ownTags.length}, literals ${r.literals.length}`);
  for (const b of r.sampleBroken) console.log(`          broken: ${b}`);
  if (r.deadIn.length) console.log(`          does nothing on: ${r.deadIn.join(', ')}`);
}
const clean = pairs.filter((p) => !p.errors.length && !p.problems.length && !p.quarantined.length).length;
const acts = pairs.filter((p) => p.contributes).length;
console.log(`\npairs: ${clean}/${pairs.length} clean, ${acts}/${pairs.length} where the added game's rules act`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ pairs, report }, null, 1));
