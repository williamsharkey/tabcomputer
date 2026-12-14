/**
 * Game Feed's rules (docs/GAMEFEED.md): a grid of cells (live games and prompt
 * cards) that a person on a phone taps instead of prompting. Pure data: the app
 * (src/desktop/apps/gamefeed.ts) draws it, the builder makes the games.
 *
 * Taps: ♥ (keep it, and more like it), 👎 (gone on the next refresh, and less
 * like it), select (mix it into the next generation), 📌 (a game that stays).
 * Refresh keeps at most half the grid (pins, then the latest hearts and typed
 * prompts), so at least half of every new generation is new.
 */
import { IDEAS, MODS } from './ideas';

export type Kind = 'game' | 'prompt';
export type Status = 'ready' | 'queued' | 'building' | 'built' | 'failed';
export interface Cell {
  id: string;
  kind: Kind;
  /** a prompt card's text; for a game, what it is being built toward */
  text: string;
  /** a game's title (game.json) */
  title?: string;
  /** a game's folder in the tab */
  dir?: string;
  /** what it was made from: cell ids, or `preset:ID` */
  from?: string[];
  status?: Status;
  /** times (ms) of the person's taps; 0 or missing: not */
  heart?: number;
  down?: number;
  pinned?: number;
  /** a prompt the person typed */
  typed?: number;
  selected?: boolean;
  /** the generation it was born in */
  born: number;
  /** where a prompt card came from: the person, Claude, or the built-in ideas */
  source?: 'typed' | 'claude' | 'ideas';
}
export interface FeedState {
  v: 1;
  cells: Record<string, Cell>;
  /** each generation's cells, in grid order */
  gens: string[][];
  /** the generation on screen (back and forward move it) */
  at: number;
  next: number;
  /** prompt ideas Claude proposed (newest last), drawn from with the built-in ones */
  ideas: string[];
  /** prompts shown lately, not shown again soon */
  seen: string[];
}

export const emptyState = (): FeedState => ({ v: 1, cells: {}, gens: [], at: -1, next: 1, ideas: [], seen: [] });

/**
 * The grid for a screen: whole rows (no empty spots), cells as square as can be and near a
 * comfortable size (about 170 px on a phone, 300 px on a bigger screen): 4-6 cells on a phone,
 * 6-16 on a bigger screen, more columns on a wide monitor.
 */
export function feedGrid(w: number, h: number): { cols: number; rows: number; n: number } {
  const phone = Math.min(w, h) < 600;
  const target = phone ? 170 : 300;
  const lo = phone ? 4 : 6;
  const hi = Math.max(lo, Math.min(phone ? 6 : 16, Math.floor((w * h) / (target * target))));
  let best = { cols: 2, rows: 2, n: 4 }, score = Infinity;
  for (let c = 1; c <= hi; c++) for (let r = 1; r <= hi; r++) {
    const n = c * r;
    if (n < lo || n > hi) continue;
    const cw = w / c, ch = h / r;
    const v = Math.abs(Math.log(cw / ch)) + 0.5 * Math.abs(Math.log((cw * ch) / (target * target)));
    if (v < score) { score = v; best = { cols: c, rows: r, n }; }
  }
  return best;
}
export const feedSize = (w: number, h: number) => feedGrid(w, h).n;

/** What a refresh may keep, for a grid of n: half of it, and up to 4 pins (a third of a small grid). */
export function limits(n: number) {
  const keep = Math.floor(n / 2);
  return { keep, pins: Math.min(4, Math.floor(n / 3), keep) };
}

export const current = (s: FeedState): Cell[] => (s.gens[s.at] ?? []).map((id) => s.cells[id]).filter(Boolean);

/** The cells a refresh keeps, in order: pins (oldest first), then the latest hearts and typed prompts. Thumbs-down never stays. */
export function keepers(s: FeedState, n: number): Cell[] {
  const { keep, pins } = limits(n);
  const live = current(s).filter((c) => !c.down);
  const pinned = live.filter((c) => c.pinned).sort((a, b) => a.pinned! - b.pinned!).slice(0, pins);
  // A smaller grid may have fewer pin slots. Overflow pins stay in history
  // and must not take another slot through a heart.
  const rest = live.filter((c) => !c.pinned && (c.heart || c.typed))
    .sort((a, b) => Math.max(b.heart ?? 0, b.typed ?? 0) - Math.max(a.heart ?? 0, a.typed ?? 0));
  // typed prompts no longer on screen (typed in an older generation) come back too
  const typedElsewhere = Object.values(s.cells).filter((c) => c.typed && !c.down && !live.includes(c)).sort((a, b) => b.typed! - a.typed!).slice(0, 4);
  return [...pinned, ...rest, ...typedElsewhere].filter((c, i, all) => all.indexOf(c) === i).slice(0, keep);
}

const STOP = new Set('a an the and or of in on to with for at by from it its is are be as that this you your my me i we our make game about like more less some very much into out up down over under where who what when how than then just so but not no'.split(' '));
const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));

/** How much the person seems to like a text: words shared with what they hearted, minus words shared with what they turned down. */
export function taste(s: FeedState, text: string): number {
  const liked = new Map<string, number>(), disliked = new Map<string, number>();
  for (const c of Object.values(s.cells)) {
    const m = c.heart ? liked : c.down ? disliked : null;
    if (!m) continue;
    for (const w of new Set(words(`${c.text} ${c.title ?? ''}`))) m.set(w, (m.get(w) ?? 0) + 1);
  }
  let score = 0;
  for (const w of new Set(words(text))) score += Math.min(2, liked.get(w) ?? 0) - 1.5 * Math.min(2, disliked.get(w) ?? 0);
  return score;
}

/** What the person likes and doesn't, for Claude (the proposer and the builder) */
export function tasteSummary(s: FeedState): string {
  const all = Object.values(s.cells);
  const recent = (xs: Cell[], k: 'heart' | 'down') => xs.filter((c) => c[k]).sort((a, b) => b[k]! - a[k]!);
  const line = (c: Cell) => (c.kind === 'game' ? `game "${c.title ?? c.text}"${c.title && c.text ? ` (${c.text})` : ''}` : `idea "${c.text}"`);
  const likes = recent(all, 'heart').slice(0, 10).map(line);
  const downs = recent(all, 'down').slice(0, 8).map(line);
  const typed = all.filter((c) => c.typed).sort((a, b) => b.typed! - a.typed!).slice(0, 5).map((c) => `"${c.text}"`);
  return [
    likes.length ? `Liked: ${likes.join('; ')}.` : 'Nothing liked yet.',
    downs.length ? `Disliked: ${downs.join('; ')}.` : '',
    typed.length ? `Typed themselves: ${typed.join('; ')}.` : '',
  ].filter(Boolean).join('\n');
}

/** A small seeded random (the plan is the same for the same seed: tests) */
export function rng(seed: number) {
  let x = (seed >>> 0) || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1_000_000) / 1_000_000; };
}

/** The next idea to show: Claude's and the built-in ones, by taste and a little chance, not one shown lately or already on screen. */
export function pickIdea(s: FeedState, rnd: () => number, avoid: Set<string> = new Set()): string {
  const shown = new Set([...s.seen, ...avoid, ...current(s).map((c) => c.text)]);
  const pool = [...new Set([...s.ideas.slice(-40), ...IDEAS])].filter((t) => !shown.has(t));
  const from = pool.length ? pool : IDEAS;
  // Claude's ideas are newer and made for this person: a head start
  const fresh = new Set(s.ideas.slice(-12));
  let best = from[0], score = -Infinity;
  for (const t of from) { const v = taste(s, t) + (fresh.has(t) ? 1 : 0) + rnd() * 2.2; if (v > score) { score = v; best = t; } }
  return best;
}

export type Make =
  | { kind: 'prompt'; text: string }
  | { kind: 'game'; text: string; template: string[]; mod: boolean };

/**
 * What a refresh makes: the cells it keeps, and new ones to fill the grid (at least half of it).
 * New games start from a template (a selected game, then a liked one, then a preset) that the
 * builder copies at once and Claude rebuilds toward the game's text. Selected prompts are mixed
 * into every new game; selected games are templates (two or more: the first new game combines them).
 */
export function plan(s: FeedState, n: number, presets: string[], seed = Date.now()): { keep: Cell[]; make: Make[] } {
  const rnd = rng(seed);
  const keep = keepers(s, n);
  const fresh = n - keep.length;
  const live = current(s).filter((c) => !c.down);
  const selGames = live.filter((c) => c.selected && c.kind === 'game' && c.dir);
  const selPrompts = live.filter((c) => c.selected && c.kind === 'prompt').map((c) => c.text);
  const liked = Object.values(s.cells).filter((c) => c.kind === 'game' && c.heart && !c.down && c.dir).sort((a, b) => b.heart! - a.heart!).slice(0, 6);
  const nPrompts = fresh <= 1 ? fresh : Math.max(1, Math.round(fresh / 3));
  const nGames = fresh - nPrompts;
  const make: Make[] = [];
  const used = new Set<string>();
  const shuffled = [...presets].sort(() => rnd() - 0.5);
  // what the person picked makes about two thirds of the new games (in turns, so they differ);
  // the rest explore (liked games and presets with fresh ideas), so the feed keeps surprising
  const picked = selGames.length || selPrompts.length;
  const fromPicks = picked ? Math.max(1, Math.ceil((nGames * 2) / 3)) : 0;
  const uses = new Map<string, number>();
  const useOk = (id: string) => (uses.get(id) ?? 0) < 2;
  const use = (id: string) => { uses.set(id, (uses.get(id) ?? 0) + 1); return id; };
  let presetAt = 0;
  const nextPreset = () => `preset:${shuffled[presetAt++ % Math.max(1, shuffled.length)] ?? 'horde'}`;
  for (let i = 0; i < nGames; i++) {
    let template: string[];
    let idea: string;
    let mod = false;
    if (i < fromPicks) {
      // templates: the picked games in turn (two or more: the first new game combines them); else liked/presets
      if (selGames.length >= 2 && i === 0) template = selGames.map((c) => c.id);
      else if (selGames.length) template = [selGames[i % selGames.length].id];
      else { const l = liked.find((c) => useOk(c.id)); template = [l && i % 2 === 1 ? use(l.id) : nextPreset()]; }
      // prompts: the picked ones in turn (two or more: the first game gets them all); a picked game with none is changed (a mod)
      if (selPrompts.length >= 2 && i === 0) idea = selPrompts.join('; ');
      else if (selPrompts.length) idea = selPrompts[i % selPrompts.length];
      else { idea = MODS[Math.floor(rnd() * MODS.length)]; mod = true; }
    } else {
      const l = liked.find((c) => useOk(c.id) && !uses.has(c.id)) ?? liked.find((c) => useOk(c.id));
      template = [l && i % 2 === 0 ? use(l.id) : nextPreset()];
      idea = pickIdea(s, rnd, used);
    }
    used.add(idea);
    make.push({ kind: 'game', text: idea, template, mod });
  }
  for (let i = 0; i < nPrompts; i++) { const t = pickIdea(s, rnd, used); used.add(t); make.push({ kind: 'prompt', text: t }); }
  // interleave prompts among the games, so cards aren't all at the end
  const games = make.filter((m) => m.kind === 'game'), cards = make.filter((m) => m.kind === 'prompt');
  const mixed: Make[] = [];
  const every = cards.length ? Math.max(1, Math.round((games.length + cards.length) / cards.length)) : Infinity;
  while (games.length || cards.length) { if (cards.length && (mixed.length % every === every - 1 || !games.length)) mixed.push(cards.shift()!); else mixed.push(games.shift()!); }
  return { keep, make: mixed };
}

/** A new generation on screen: the kept cells, then the new ones. Selections are used up; going forward from an older generation drops the ones after it. */
export function pushGeneration(s: FeedState, keep: Cell[], made: Cell[]): void {
  for (const c of [...keep, ...made]) { c.selected = false; s.cells[c.id] = c; }
  s.gens = s.gens.slice(0, s.at + 1);
  s.gens.push([...keep, ...made].map((c) => c.id));
  s.at = s.gens.length - 1;
  s.seen = [...s.seen, ...made.map((c) => c.text)].slice(-80);
}

export const newId = (s: FeedState, kind: Kind) => `${kind === 'game' ? 'g' : 'p'}${s.next++}`;

/** A cell for a prompt the person typed: it stays (the latest 4) until they turn it down. */
export function typedPrompt(s: FeedState, text: string, now = Date.now()): Cell {
  const c: Cell = { id: newId(s, 'prompt'), kind: 'prompt', text: text.trim().replace(/\s+/g, ' '), typed: now, born: s.at, source: 'typed', selected: true };
  s.cells[c.id] = c;
  if (s.at < 0) { s.gens.push([]); s.at = 0; }
  s.gens[s.at] = [c.id, ...s.gens[s.at]];
  // older typed prompts beyond 4 stop sticking around (still in history and taste)
  const typed = Object.values(s.cells).filter((x) => x.typed).sort((a, b) => b.typed! - a.typed!);
  for (const old of typed.slice(4)) old.typed = 0;
  return c;
}

/** Back and forward through generations */
export const canBack = (s: FeedState) => s.at > 0;
export const canForward = (s: FeedState) => s.at < s.gens.length - 1;
export function step(s: FeedState, d: -1 | 1): boolean { const to = s.at + d; if (to < 0 || to >= s.gens.length) return false; s.at = to; return true; }

/** Folders no generation in the history and no heart still needs (the app deletes them); history beyond 30 generations is dropped */
export function prune(s: FeedState, maxGens = 30): string[] {
  if (s.gens.length > maxGens) { const drop = s.gens.length - maxGens; s.gens = s.gens.slice(drop); s.at = Math.max(0, s.at - drop); }
  const needed = new Set(s.gens.flat());
  const gone: string[] = [];
  for (const [id, c] of Object.entries(s.cells)) {
    if (needed.has(id) || c.heart || c.pinned || c.typed) continue;
    if (c.dir) gone.push(c.dir);
    delete s.cells[id];
  }
  return gone;
}

/** A prompt card's look, from its text: two or three colors, a gradient kind, a typeface. */
export function artFor(text: string) {
  let h = 2166136261;
  for (const ch of text) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const r = rng(h);
  const hue = Math.floor(r() * 360), h2 = (hue + 40 + Math.floor(r() * 140)) % 360, h3 = (hue + 180 + Math.floor(r() * 60)) % 360;
  const c = (x: number, l: number) => `hsl(${x} 78% ${l}%)`;
  const kinds = [
    `linear-gradient(${Math.floor(r() * 360)}deg, ${c(hue, 52)}, ${c(h2, 42)} 60%, ${c(h3, 30)})`,
    `radial-gradient(circle at ${20 + Math.floor(r() * 60)}% ${20 + Math.floor(r() * 60)}%, ${c(h2, 62)}, ${c(hue, 38)} 55%, ${c(h3, 18)})`,
    `conic-gradient(from ${Math.floor(r() * 360)}deg at 30% 70%, ${c(hue, 50)}, ${c(h2, 44)}, ${c(h3, 36)}, ${c(hue, 50)})`,
    `repeating-linear-gradient(${Math.floor(r() * 180)}deg, ${c(hue, 46)} 0 18px, ${c(h2, 40)} 18px 36px)`,
  ];
  const fonts = [
    { family: 'Georgia, "Times New Roman", serif', style: 'italic', weight: 700, transform: 'none' },
    { family: '"Avenir Next", "Futura", "Trebuchet MS", system-ui, sans-serif', style: 'normal', weight: 800, transform: 'uppercase' },
    { family: '"Marker Felt", "Chalkboard SE", "Comic Sans MS", cursive', style: 'normal', weight: 700, transform: 'none' },
    { family: 'Menlo, "Courier New", ui-monospace, monospace', style: 'normal', weight: 700, transform: 'lowercase' },
    { family: 'Impact, "Arial Black", system-ui, sans-serif', style: 'normal', weight: 900, transform: 'uppercase' },
  ];
  return { background: kinds[Math.floor(r() * kinds.length)], font: fonts[Math.floor(r() * fonts.length)], tilt: Math.round((r() - 0.5) * 6) };
}
