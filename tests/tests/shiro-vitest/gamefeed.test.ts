// Game Feed's rules (src/gamefeed/feed.ts): what a refresh keeps and makes, taste, history.
import { describe, it, expect } from 'vitest';
import * as F from '../../../src/gamefeed/feed';

const PRESETS = ['horde', 'mower', 'kart', 'tilt', 'flock', 'putt'];
/** a refresh as the app does it: the plan's new cells become cells */
function refresh(s: F.FeedState, n: number, seed = 1) {
  const p = F.plan(s, n, PRESETS, seed);
  const made = p.make.map((m) => ({ id: F.newId(s, m.kind), kind: m.kind, text: m.text, born: s.gens.length, ...(m.kind === 'game' ? { dir: `/feed/${s.next}`, from: m.template, title: m.text.slice(0, 12) } : {}) } as F.Cell));
  F.pushGeneration(s, p.keep, made);
  return { ...p, made };
}

describe('Game Feed', () => {
  it('sizes the grid for the screen: 6 cells on a phone, more on a desktop, up to 16 on a very big one', () => {
    expect(F.feedSize(390, 700)).toBe(6);
    expect(F.feedGrid(1440, 800)).toEqual({ cols: 4, rows: 3, n: 12 });
    expect(F.feedGrid(1920, 1000).cols).toBeGreaterThan(F.feedGrid(1440, 800).cols); // a wide monitor: more columns
    expect(F.feedSize(3440, 1400)).toBeGreaterThanOrEqual(10);
    // whole rows, cells near square
    for (const [w, h] of [[390, 640], [1440, 800], [1024, 700], [3440, 1300], [800, 1100]]) { const g = F.feedGrid(w, h); expect(g.cols * g.rows).toBe(g.n); const a = (w / g.cols) / (h / g.rows); expect(a).toBeGreaterThan(0.6); expect(a).toBeLessThan(1.6); }
    expect(F.limits(6)).toEqual({ keep: 3, pins: 2 });
    expect(F.limits(12)).toEqual({ keep: 6, pins: 4 });
  });

  it('every refresh is at least half new, however much is hearted, pinned or typed', () => {
    for (const n of [6, 9, 12]) {
      const s = F.emptyState();
      refresh(s, n, 1);
      for (let round = 0; round < 6; round++) {
        // heart and pin everything on screen, and type two prompts
        for (const c of F.current(s)) { c.heart = Date.now() + round; if (c.kind === 'game') c.pinned = Date.now(); }
        F.typedPrompt(s, `typed ${round}a`); F.typedPrompt(s, `typed ${round}b`);
        const before = new Set(F.current(s).map((c) => c.id));
        const r = refresh(s, n, round + 2);
        const now = F.current(s);
        expect(now.length).toBe(n);
        expect(now.filter((c) => !before.has(c.id)).length).toBeGreaterThanOrEqual(Math.ceil(n / 2));
        expect(r.keep.filter((c) => c.pinned).length).toBeLessThanOrEqual(F.limits(n).pins);
      }
    }
  });

  it('does not bring excess pins back as favorites when a desktop grid shrinks to a phone', () => {
    const s = F.emptyState();
    refresh(s, 12, 1);
    const [a, b, c, d] = F.current(s).filter(x => x.kind === 'game');
    a.pinned = 1; b.pinned = 2; c.pinned = 3;
    c.heart = 10; d.heart = 5;
    expect(F.keepers(s, 6).map(x => x.id)).toEqual([a.id, b.id, d.id]);
    expect(F.keepers(s, 12).map(x => x.id)).toEqual([a.id, b.id, c.id, d.id]);
  });

  it('keeps pins first, then the latest hearts; thumbs-down never stays; plain cells go', () => {
    const s = F.emptyState();
    refresh(s, 12, 3);
    const [a, b, c, d, e] = F.current(s);
    a.pinned = 1; b.heart = 5; c.heart = 9; d.down = 3; d.heart = 10; e.selected = true;
    const r = refresh(s, 12, 4);
    expect(r.keep.map((x) => x.id)).toEqual([a.id, c.id, b.id]);
    expect(F.current(s).some((x) => x.id === d.id || x.id === e.id)).toBe(false);
  });

  it('a typed prompt is a selected card at once and sticks around (the latest four)', () => {
    const s = F.emptyState();
    refresh(s, 12, 5);
    const typed = [1, 2, 3, 4, 5].map((k) => F.typedPrompt(s, `my idea ${k}`, 1000 + k));
    expect(F.current(s)[0].text).toBe('my idea 5');
    expect(typed[4].selected).toBe(true);
    refresh(s, 12, 6);
    const texts = F.current(s).map((c) => c.text);
    for (const k of [2, 3, 4, 5]) expect(texts).toContain(`my idea ${k}`);
    expect(texts).not.toContain('my idea 1');
  });

  it('picks make two thirds of the new games (in turns; two picked games: the first combines them), the rest explore', () => {
    const s = F.emptyState();
    refresh(s, 12, 7);
    const games = F.current(s).filter((c) => c.kind === 'game');
    const cards = F.current(s).filter((c) => c.kind === 'prompt');
    games[0].selected = true; games[1].selected = true; cards[0].selected = true;
    const p = F.plan(s, 12, PRESETS, 8);
    const made = p.make.filter((m) => m.kind === 'game') as Extract<F.Make, { kind: 'game' }>[];
    const fromPicks = Math.ceil((made.length * 2) / 3);
    expect(made[0].template).toEqual([games[0].id, games[1].id]);
    for (const m of made.slice(0, fromPicks)) { expect(m.text).toBe(cards[0].text); expect(m.template.every((t) => [games[0].id, games[1].id].includes(t))).toBe(true); }
    for (const m of made.slice(fromPicks)) expect(m.text).not.toBe(cards[0].text);
    // no template more than twice outside the picks
    const counts: Record<string, number> = {};
    for (const m of made.slice(fromPicks)) for (const t of m.template) if (!t.startsWith('preset:')) counts[t] = (counts[t] ?? 0) + 1;
    expect(Math.max(0, ...Object.values(counts))).toBeLessThanOrEqual(2);
    // two picked prompts: the first game gets both, the others one each in turn
    cards[1].selected = true;
    const p3 = F.plan(s, 12, PRESETS, 10);
    const g3 = p3.make.filter((m) => m.kind === 'game');
    expect(g3[0].text).toBe(`${cards[0].text}; ${cards[1].text}`);
    expect(new Set(g3.slice(1, 3).map((m) => m.text))).toEqual(new Set([cards[0].text, cards[1].text]));
    // a game picked with no prompt: it is changed (a mod)
    cards[0].selected = false; cards[1].selected = false;
    const p2 = F.plan(s, 12, PRESETS, 9);
    const g2 = p2.make.filter((m) => m.kind === 'game') as Extract<F.Make, { kind: 'game' }>[];
    expect(g2.slice(0, Math.ceil((g2.length * 2) / 3)).every((m) => m.mod)).toBe(true);
  });

  it('learns: ideas sharing words with hearts come up more, with thumbs-down less', () => {
    const s = F.emptyState();
    s.cells.x = { id: 'x', kind: 'prompt', text: 'a dragon in space', heart: 1, born: 0 };
    s.cells.y = { id: 'y', kind: 'prompt', text: 'a cozy farm harvest', down: 1, born: 0 };
    expect(F.taste(s, 'space pirates')).toBeGreaterThan(0);
    expect(F.taste(s, 'a farm in winter')).toBeLessThan(0);
    const picks = Array.from({ length: 40 }, (_, i) => F.pickIdea(s, F.rng(i + 1)));
    expect(picks.filter((t) => /farm/.test(t)).length).toBe(0);
    expect(F.tasteSummary(s)).toMatch(/Liked: idea "a dragon in space"[\s\S]*Disliked: idea "a cozy farm harvest"/);
  });

  it('back and forward move through generations; a refresh from an older one drops the ones after it', () => {
    const s = F.emptyState();
    refresh(s, 6, 1); refresh(s, 6, 2); refresh(s, 6, 3);
    expect(F.canForward(s)).toBe(false);
    F.step(s, -1); F.step(s, -1);
    expect(s.at).toBe(0);
    expect(F.canBack(s)).toBe(false);
    refresh(s, 6, 4);
    expect(s.gens.length).toBe(2);
    // folders nothing needs any more
    const gone = F.prune(s);
    expect(gone.length).toBeGreaterThan(0);
    for (const id of s.gens.flat()) expect(s.cells[id]).toBeTruthy();
  });

  it('prompt cards get their own look from their text', () => {
    const a = F.artFor('a penguin sliding downhill'), b = F.artFor('a penguin sliding downhill'), c = F.artFor('a dragon toasting marshmallows');
    expect(a).toEqual(b);
    expect(a.background).not.toBe(c.background);
  });
});
