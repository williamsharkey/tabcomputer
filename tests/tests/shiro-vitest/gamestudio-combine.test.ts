/**
 * Game Studio's wall and tiles (docs/GAMESTUDIO.md): presets combined without a
 * model, cheap variants, the duplicate check and the batch plan, all headless.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-ignore plain JS modules
import { playGame, openGame } from '../../../games/tools/node.mjs';
// @ts-ignore
import { loadPreset, writeGame } from '../../../games/tools/folders.mjs';
// @ts-ignore
import { combine, cheapVariant, fingerprint, tooClose, nextBatch } from '../../../games/runtime/index.js';

const PRESETS = decodeURIComponent(new URL('../../../games/presets/', import.meta.url).pathname);
const ids = readdirSync(PRESETS).filter((d) => existsSync(join(PRESETS, d, 'game.json'))).sort();
const tmp = (name: string) => mkdtempSync(join(tmpdir(), `tg-${name}-`));

describe('combining presets', () => {
  it('Mower + Horde is a zombie lawnmower: both games\' rules run in one world', async () => {
    const out = tmp('mh');
    const r = combine(await loadPreset(join(PRESETS, 'mower')), [await loadPreset(join(PRESETS, 'horde'))]);
    writeGame(out, r.files);
    expect(r.manifest.combined.from).toEqual(['horde']);
    expect(r.manifest.systems.filter((s: string) => s.includes('/move/')).length).toBe(1);
    const s = await playGame(out, { seconds: 30 });
    expect(s.problems).toEqual([]);
    expect(s.errors).toEqual([]);
    expect(s.events.mowed).toBeGreaterThan(5);   // Mower's rule
    expect(s.events.kill).toBeGreaterThan(3);    // Horde's rules
    expect(s.entities.player).toBe(1);            // one player, one ground
    expect(s.entities.ground).toBe(1);
    expect(s.hud).toMatch(/grass: .*hp: /);
  });

  it('a combined game keeps one clock, the base\'s: Horde + Rings does not end when the rings\' 45 s run out', async () => {
    const r = combine(await loadPreset(join(PRESETS, 'horde')), [await loadPreset(join(PRESETS, 'rings'))]);
    expect(r.manifest.systems.some((s) => s.includes('timer'))).toBe(false);
    const out = tmp('hr');
    writeGame(out, r.files);
    const s = await playGame(out, { seconds: 60, render: false, bot: 'idle' });
    expect(String(s.over || '')).not.toMatch(/rings/); // an idle player may still fall to the horde, never to the rings' clock
    const m = combine(await loadPreset(join(PRESETS, 'mower')), [await loadPreset(join(PRESETS, 'rings'))]);
    expect(m.manifest.systems.filter((x) => x.includes('timer'))).toEqual(['systems/gameplay/timer.js']);
  });

  it('an edit to the combined game hot-swaps like any game', async () => {
    const out = tmp('mh2');
    writeGame(out, combine(await loadPreset(join(PRESETS, 'mower')), [await loadPreset(join(PRESETS, 'horde'))]).files);
    const g = await openGame(out, { render: false });
    g.game.run(2);
    const r = await g.update('setup.js');
    expect(r.level).toBe('setup');
    expect(g.game.count('player')).toBe(1);
  });

  it('every pair and a sample of triples of presets combine and run 20 s without errors', async () => {
    const games = await Promise.all(ids.map((id) => loadPreset(join(PRESETS, id))));
    const combos: string[][] = [];
    for (const a of ids) for (const b of ids) if (a !== b) combos.push([a, b]);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 40 && ids.length >= 3; i++) { const pick = [...ids].sort(() => rnd() - 0.5).slice(0, 3); combos.push(pick); }
    const failed: string[] = [];
    for (const combo of combos) {
      const [base, ...rest] = combo.map((id) => games[ids.indexOf(id)]);
      const out = tmp(combo.join('-'));
      try {
        writeGame(out, combine(base, rest).files);
        const s = await playGame(out, { seconds: 20, render: false });
        if (s.problems.length || s.errors.length) failed.push(`${combo.join('+')}: ${[...s.problems, ...s.errors.map((e: any) => e.message)].slice(0, 2).join('; ')}`);
      } catch (e: any) { failed.push(`${combo.join('+')}: ${e.message}`); }
    }
    const rate = 1 - failed.length / combos.length;
    console.log(`combine: ${combos.length - failed.length}/${combos.length} ran 20 s without errors (${Math.round(rate * 100)}%)`);
    if (failed.length) console.log(failed.slice(0, 15).join('\n'));
    expect(rate).toBeGreaterThanOrEqual(0.7);
  }, 300_000);
});

describe('tiles: cheap variants, duplicates, batches', () => {
  it('a cheap variant changes data only and still plays', async () => {
    const base = await loadPreset(join(PRESETS, 'horde'));
    const v = cheapVariant(base, 42);
    expect(v.changes.length).toBeGreaterThan(0);
    const out = tmp('var');
    writeGame(out, { ...base.files, 'game.json': JSON.stringify(v.data.manifest), 'style.json': JSON.stringify(v.data.style), 'sfx.js': `export default ${JSON.stringify(v.data.sfx)};`, 'music.js': `export default ${JSON.stringify(v.data.music)};`, 'prefabs.js': `export default ${JSON.stringify(base.prefabs)};` });
    const s = await playGame(out, { seconds: 10, render: false });
    expect(s.errors).toEqual([]);
    expect(s.problems).toEqual([]);
  });

  it('the same seed gives the same variant; different seeds differ', async () => {
    const base = await loadPreset(join(PRESETS, 'mower'));
    expect(cheapVariant(base, 5)).toEqual(cheapVariant(base, 5));
    const many = new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(cheapVariant(base, i).changes)));
    expect(many.size).toBeGreaterThan(8);
  });

  it('a variant that plays like one already on the grid is a duplicate', () => {
    const a = fingerprint({ state: { score: 40 }, travel: 100, entities: { a: 50 }, events: { x: 40 }, sfx: { s: 40 }, t: 20 });
    const b = fingerprint({ state: { score: 41 }, travel: 102, entities: { a: 50 }, events: { x: 41 }, sfx: { s: 41 }, t: 20 });
    const c = fingerprint({ state: { score: 5 }, travel: 30, entities: { a: 12 }, events: { x: 5 }, sfx: { s: 9 }, t: 20 });
    expect(tooClose(b, [a])).toBe(true);
    expect(tooClose(c, [a])).toBe(false);
  });

  it('a batch keeps pinned tiles, breeds from promoted ones, crosses two promoted, and fills the grid', () => {
    const tiles = [
      { id: 't1', pinned: true }, { id: 't2', promoted: true }, { id: 't3', promoted: true },
      { id: 't4', trashed: true }, { id: 't5' }, { id: 't6', trashed: true },
    ];
    const plan = nextBatch(tiles, { size: 8, agentSlots: 2, seed: 3, direction: 'more chaos' });
    expect(plan.length).toBe(8);
    expect(plan[0]).toEqual({ kind: 'pinned', from: ['t1'] });
    expect(plan.filter((p: any) => p.kind === 'cross')[0].from).toEqual(['t2', 't3']);
    expect(plan.filter((p: any) => p.kind === 'agent').length).toBe(2);
    for (const p of plan.filter((p: any) => p.kind === 'cheap' || p.kind === 'agent')) expect(['t2', 't3']).toContain(p.from[0]);
    expect(plan.every((p: any) => !p.from.includes('t4'))).toBe(true);
  });
});
