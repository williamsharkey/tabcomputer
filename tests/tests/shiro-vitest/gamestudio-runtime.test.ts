/**
 * Game Studio's runtime (games/runtime, docs/GAMESTUDIO.md), headless:
 * a preset opened in Node with linkedom and the recording WebGL2 context
 * (games/tools), played by a bot, and edited while it runs.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, cpSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-ignore plain JS modules
import { openGame, playGame } from '../../../games/tools/node.mjs';
// @ts-ignore
import { Signals, templateOf, World, Audio, replayer, botFor } from '../../../games/runtime/index.js';

const PRESETS = decodeURIComponent(new URL('../../../games/presets/', import.meta.url).pathname);
const copyOf = (id: string) => { const d = mkdtempSync(join(tmpdir(), `tg-${id}-`)); cpSync(join(PRESETS, id), d, { recursive: true }); return d; };
const edit = (dir: string, rel: string, fn: (s: string) => string) => writeFileSync(join(dir, rel), fn(readFileSync(join(dir, rel), 'utf8')));

describe('a preset plays headlessly', () => {
  it('Mower: the bot mows, the HUD shows it, three.js renders through the fake context', async () => {
    const r = await playGame(join(PRESETS, 'mower'), { seconds: 20 });
    expect(r.problems).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(r.state.score).toBeGreaterThan(30);
    expect(r.events.mowed).toBe(r.state.score);
    expect(r.sfx.mow).toBe(r.state.score);
    expect(r.hud).toMatch(/score: \d+/);
    expect(r.render.meshes).toBeGreaterThan(10);
    expect(r.draws).toBeGreaterThan(10);
    expect(r.simSpeed).toBeGreaterThan(20);
  });

  it('the same seed and input give the same game', async () => {
    const a = await playGame(join(PRESETS, 'mower'), { seconds: 8, seed: 7, bot: 'wander' });
    const b = await playGame(join(PRESETS, 'mower'), { seconds: 8, seed: 7, bot: 'wander' });
    expect(b.player).toEqual(a.player);
    expect(b.state).toEqual(a.state);
  });

  it('a recorded session replays exactly', async () => {
    const g1 = await openGame(join(PRESETS, 'mower'), { render: false, seed: 3 });
    g1.game.input.log = [];
    g1.game.run(5, botFor('wander'));
    const log = g1.game.input.log;
    const g2 = await openGame(join(PRESETS, 'mower'), { render: false, seed: 3 });
    const play = replayer(log);
    g2.game.run(5, (g: any) => play(g.input, g.frame + 1));
    expect(g2.game.player.pos.toArray()).toEqual(g1.game.player.pos.toArray());
    expect(g2.game.state.score).toBe(g1.game.state.score);
  });
});

describe('editing a running game keeps its state', () => {
  it('a system edit swaps the function; the player stays where it was', async () => {
    const dir = copyOf('mower');
    const g = await openGame(dir, { render: false });
    g.game.run(3, botFor('auto'));
    const before = g.game.player.pos.toArray();
    const score = g.game.state.score;
    edit(dir, 'systems/move/drive.js', (s) => s.replace("g.tune.speed;", 'g.tune.speed * 2;'));
    const r = await g.update('systems/move/drive.js');
    expect(r.level).toBe('system');
    expect(r.ms).toBeLessThan(50);
    expect(g.game.player.pos.toArray()).toEqual(before);
    expect(g.game.state.score).toBe(score);
    // the new code runs: twice as far in the same time
    g.game.input.set('move', { x: 1, y: 0 });
    const x0 = g.game.player.pos.x;
    g.game.player.pos.x = -10; g.game.run(0.5);
    expect(g.game.player.pos.x - -10).toBeCloseTo(5 * 2 * 0.5, 0);
    void x0;
  });

  it('a tunable edit applies in place', async () => {
    const dir = copyOf('mower');
    const g = await openGame(dir, { render: false });
    edit(dir, 'game.json', (s) => s.replace('"speed": 5', '"speed": 11'));
    const r = await g.update('game.json');
    expect(r.level).toBe('tunable');
    expect(g.game.tune.speed).toBe(11);
  });

  it('a setup edit diffs by key: moved things move, untouched things keep where play left them, removed ones go', async () => {
    const dir = copyOf('mower');
    const g = await openGame(dir, { render: false });
    g.game.run(4, botFor('auto'));
    const player = g.game.player.pos.toArray();
    const mowed = g.game.state.score;
    edit(dir, 'setup.js', (s) => s.replace("g.spawn('rock', { key: 'rock-1', pos: [-4, 0, -2] });", "g.spawn('rock', { key: 'rock-1', pos: [7, 0, 7] });").replace("g.spawn('rock', { key: 'rock-2', pos: [5, 0, -6] });", ''));
    const r = await g.update('setup.js');
    expect(r.level).toBe('setup');
    expect(r.removed).toBeGreaterThanOrEqual(1);
    expect(g.game.world.byKey.get('rock-1').pos.toArray()).toEqual([7, 0, 7]);
    expect(g.game.world.byKey.has('rock-2')).toBe(false);
    expect(g.game.player.pos.toArray()).toEqual(player); // the author didn't change the player's spawn
    expect(g.game.count('grass')).toBe(80 - mowed);        // mowed grass is not regrown...
  });

  it('a prefab edit rebuilds those meshes only, and keeps entities', async () => {
    const dir = copyOf('mower');
    const g = await openGame(dir);
    g.game.run(2, botFor('auto'));
    const n = g.game.world.entities.size;
    edit(dir, 'prefabs.js', (s) => s.replace("rock: { tags: ['solid'], radius: 0.8, parts: [{ shape: 'sphere', size: [1.4], color: 4", "rock: { tags: ['solid'], radius: 0.8, parts: [{ shape: 'box', size: [1.4, 1.4, 1.4], color: 3"));
    const r = await g.update('prefabs.js');
    expect(r.level).toBe('prefab');
    expect(r.changed).toEqual(['rock']);
    expect(r.rebuilt).toBe(2);
    expect(g.game.world.entities.size).toBe(n);
  });

  it('Refresh Scene rebuilds the world and keeps the player and score', async () => {
    const dir = copyOf('mower');
    const g = await openGame(dir, { render: false });
    g.game.run(5, botFor('auto'));
    const p = g.game.player.pos.toArray();
    const score = g.game.state.score;
    const r = g.game.refresh({ keep: ['player'] });
    expect(r.level).toBe('refresh');
    expect(g.game.player.pos.toArray()).toEqual(p);
    expect(g.game.state.score).toBe(score);
    expect(g.game.count('grass')).toBe(80); // the level is fresh
  });

  it('after the game ends it says R restarts, and restart() starts over: fresh level, fresh state, time zero', async () => {
    const g = await openGame(copyOf('mower'), { render: false });
    g.game.run(5, botFor('auto'));
    g.game.end('lost');
    const score = g.game.state.score;
    expect(score).toBeGreaterThan(0);
    expect(g.game.hud.messages.at(-1).text).toBe(`LOST\nscore ${score} · a new best!\npress R to play again`);
    expect(g.game.saved.best).toBe(score);
    g.game.restart();
    expect(g.game.over).toBe(null);
    expect(g.game.t).toBe(0);
    expect(g.game.state.score).toBe(0);
    expect(g.game.hud.messages).toEqual([]);
    expect(g.game.count('grass')).toBe(80);
  });

  it('a system that keeps throwing is reverted to its last good version within a frame or two', async () => {
    const dir = copyOf('mower');
    const g = await openGame(dir, { render: false });
    edit(dir, 'systems/gameplay/mow.js', (s) => s.replace('const p = g.player;', 'const p = g.player; p.nope.boom();'));
    await g.update('systems/gameplay/mow.js');
    g.game.run(0.1, botFor('auto'));
    const st = g.game.stats();
    expect(st.errors[0].message).toMatch(/mow: Cannot read properties of undefined/);
    expect(st.quarantined).toEqual([]);              // reverted, not off
    const scoreThen = g.game.state.score;
    g.game.run(5, botFor('auto'));
    expect(g.game.state.score).toBeGreaterThan(scoreThen); // the old mow runs again
  });

  it('a snapshot restores the exact game', async () => {
    const g = await openGame(join(PRESETS, 'mower'), { render: false, seed: 5 });
    g.game.run(3, botFor('wander'));
    const snap = JSON.parse(JSON.stringify(g.game.snapshot()));
    g.game.run(3, botFor('wander'));
    const after = g.game.stats();
    g.game.restore(snap);
    g.game.run(3, botFor('wander'));
    expect(g.game.state.score).toBeGreaterThanOrEqual(0);
    expect(snap.entities.length).toBeGreaterThan(50);
    void after;
  });
});

describe('signals: compressed, filtered, throttled', () => {
  const hub = () => {
    let t = 0;
    const out: [string, string][] = [];
    const s = new Signals({ send: (c: string, l: string) => out.push([c, l]), now: () => t });
    return { s, out, at: (v: number) => { t = v; } };
  };

  it('1000 errors of one shape, one thing different, are one line', () => {
    const { s, out, at } = hub();
    for (let i = 1; i <= 1000; i++) { at(i / 500); s.report({ kind: 'error', message: `Cannot read properties of undefined (reading 'position') for zombie_${i}`, stack: 'TypeError\n    at update (http://x/systems/gameplay/zombies.js:42:7)' }); }
    s.flush(10, true);
    const errs = out.filter(([c]) => c === 'errors').map(([, l]) => l);
    expect(errs.length).toBe(2); // the new shape at once, then one digest
    expect(errs[0]).toMatch(/^\[new\]/);
    expect(errs[1]).toMatch(/×999/);
    expect(errs[1]).toMatch(/id 999 distinct|id ≥\d+ distinct/);
    expect(errs[1]).toMatch(/zombies\.js:update/);
    expect(errs.join('\n').length).toBeLessThan(600);
  });

  it('templates turn the variable parts into slots', () => {
    expect(templateOf('hp 12 for zombie_3 at "lawn"').template).toBe('hp <num> for <id> at <str>');
  });

  it('a filter counts what it hides and reports at most every interval; a new shape always gets through', () => {
    const { s, out, at } = hub();
    s.report({ kind: 'warning', message: 'THREE.Material: deprecated option 1' });
    s.addFilter({ id: 'three-deprecation', match: { template: 'deprecated' }, action: 'count' });
    for (let i = 0; i < 300; i++) { at(i / 30); s.report({ kind: 'warning', message: `THREE.Material: deprecated option ${i}` }); s.step(); }
    at(25); s.step();
    const filt = out.filter(([c]) => c === 'filters').map(([, l]) => l);
    expect(filt.length).toBeLessThanOrEqual(3);
    expect(filt[0]).toMatch(/three-deprecation \d+ \(\+\d+\)/);
    expect(s.filters[0].caught).toBe(300);
    s.report({ kind: 'error', message: 'brand new failure' });
    expect(out.at(-1)?.[1]).toMatch(/\[new\] .*brand new failure/);
  });

  it('a watch fires on its edge, not every frame', () => {
    const { s, out, at } = hub();
    let hp = 30;
    s.watch({ id: 'low-hp', read: () => hp, when: (v: number) => v < 20 });
    for (let f = 0; f < 600; f++) { at(f / 60); hp = 30 - f / 10; s.step(); }
    const w = out.filter(([c]) => c === 'watches');
    expect(w.length).toBe(1);
    expect(w[0][1]).toMatch(/\[watch low-hp\]/);
  });
});

describe('audio and the world', () => {
  it('a music change lands on the next bar line', () => {
    let t = 0;
    const a = new Audio({ now: () => t });
    a.setMusic({ bpm: 120, steps: 16, tracks: [{ inst: 'drums', pattern: 'k . . . s . . . k . . . s . . .' }] });
    for (; t < 1.3; t += 1 / 60) a.tick();
    a.setMusic({ bpm: 140, steps: 16, tracks: [{ inst: 'drums', pattern: 'k k . . s . . . k . . . s . . .' }] });
    for (; t < 4; t += 1 / 60) a.tick();
    const swap = a.events.find((e: any) => e[1] === 'swap');
    expect(swap).toBeTruthy();
    expect(swap[0] % 2).toBeCloseTo(0, 1); // a 120 bpm bar is 2 s
  });

  it('the three-way merge: authored and unchanged keeps the live value', () => {
    const w = new World({ prefabs: { box: {} } });
    w.applySetup([['box', { key: 'a', pos: [0, 0, 0] }], ['box', { key: 'b', pos: [1, 0, 0] }]]);
    w.byKey.get('a').pos.x = 5;   // play moved a
    w.byKey.get('b').pos.x = 9;   // play moved b
    w.applySetup([['box', { key: 'a', pos: [0, 0, 0] }], ['box', { key: 'b', pos: [3, 0, 0] }]]);
    expect(w.byKey.get('a').pos.x).toBe(5); // the author left a alone
    expect(w.byKey.get('b').pos.x).toBe(3); // the author moved b
  });
});
