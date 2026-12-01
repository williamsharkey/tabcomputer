// tabgame loader (docs/GAMESTUDIO.md): a game folder into a running Game, and
// hot updates by path. The same code runs in the browser (fetch and import())
// and in Node (fs and import() with a cache-busting query), so what an agent
// checks headlessly is what the player gets.
import { Game } from './game.js';

/** The files of a game folder, as game.json names them (defaults in brackets). */
export const FILES = { prefabs: 'prefabs.js', setup: 'setup.js', sfx: 'sfx.js', music: 'music.js', style: 'style.json', signals: 'signals.json' };

/**
 * io: { read(rel) → text (throws when missing), load(rel, version) → module namespace }
 * Returns { game, update(rel) } where update reloads one changed file into the running game.
 */
export async function loadGame(io, opts = {}) {
  const versions = new Map();
  const imp = async (rel) => {
    const v = (versions.get(rel) ?? 0) + 1;
    versions.set(rel, v);
    const ns = await io.load(rel, v);
    return ns;
  };
  const tryRead = async (rel) => { try { return await io.read(rel); } catch { return null; } };
  const manifest = parseManifest(await io.read('game.json'));
  const file = (k) => manifest[k] ?? FILES[k];
  const optional = async (k) => ((await tryRead(file(k))) === null ? null : (await imp(file(k))).default);
  const modules = {
    prefabs: (await optional('prefabs')) ?? {},
    setup: (await optional('setup')) ?? (() => {}),
    sfx: (await optional('sfx')) ?? {},
    music: await optional('music'),
    style: JSON.parse((await tryRead(file('style'))) ?? '{}'),
    systems: [],
  };
  for (const rel of manifest.systems ?? []) modules.systems.push([rel, systemOf(await imp(rel), rel)]);
  // bot.js (optional): how this game plays itself, for `game test` and the wall, when no stock bot can
  modules.bot = (await tryRead('bot.js')) === null ? null : (await imp('bot.js')).default ?? null;
  const game = new Game(manifest, modules, opts);
  applySignals(game, JSON.parse((await tryRead(file('signals'))) ?? '{}'));

  /** One changed file into the running game: the lightest update that works, else Refresh Scene. */
  async function update(rel) {
    rel = rel.replace(/^\.?\//, '');
    try {
      if (rel === 'game.json') {
        const next = parseManifest(await io.read('game.json'));
        const out = [];
        if (JSON.stringify(next.tunables) !== JSON.stringify(game.manifest.tunables)) out.push(game.setTunables(next.tunables ?? {}));
        if (JSON.stringify(next.camera) !== JSON.stringify(game.manifest.camera)) out.push(game.setCamera(next.camera ?? {}));
        if (JSON.stringify(next.inputs) !== JSON.stringify(game.manifest.inputs)) game.input.bind(next.inputs ?? {});
        if (JSON.stringify(next.systems) !== JSON.stringify(game.manifest.systems)) {
          const list = [];
          for (const p of next.systems ?? []) list.push([p, game.systems.some((s) => s.path === p) ? undefined : systemOf(await imp(p), p)]);
          out.push(game.setSystems(list));
        }
        game.manifest = next;
        return out.at(-1) ?? { level: 'manifest', ms: 0 };
      }
      if (rel === file('style')) return game.setStyle(JSON.parse(await io.read(rel)));
      if (rel === file('signals')) { const spec = JSON.parse(await io.read(rel)); return game.timed('signals', () => applySignals(game, spec)); }
      if (rel === file('prefabs')) return game.setPrefabs((await imp(rel)).default ?? {});
      if (rel === file('setup')) return game.setSetup((await imp(rel)).default ?? (() => {}));
      if (rel === 'bot.js') { const m = await imp(rel); return game.timed('bot', () => { game.botFn = m.default ?? null; return {}; }); }
      if (rel === file('sfx')) return game.setSfx((await imp(rel)).default ?? {});
      if (rel === file('music')) return game.setMusic((await imp(rel)).default ?? null);
      if ((game.manifest.systems ?? []).includes(rel)) return game.swapSystem(rel, systemOf(await imp(rel), rel));
      return { level: 'none', ms: 0, note: `${rel} is not part of the game (game.json lists its files)` };
    } catch (err) {
      game.signals.report({ kind: 'error', message: `update ${rel}: ${err?.message ?? err}`, stack: err?.stack, source: rel, fatal: true });
      return { level: 'failed', ms: 0, error: String(err?.message ?? err) };
    }
  }
  return { game, update, manifest };
}

/**
 * signals.json: what the watcher and error agents ask for.
 *   { "watches": [{ "id": "low-hp", "read": "state.hp", "when": "< 3", "on": "edge", "note": "..." },
 *                 { "id": "crowd", "read": "count:enemy", "when": "> 20" }],
 *     "filters": [{ "id": "deprecations", "match": { "template": "deprecated" }, "action": "count" }] }
 * read: state.NAME, tune.NAME, count:TAG, player.x|y|z, t. when: "< N", "> N", "== N", "!= N", or absent (the value itself).
 */
export function applySignals(game, spec = {}) {
  const ops = { '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '==': (a, b) => a == b, '!=': (a, b) => a != b };
  const reader = (r) => {
    const s = String(r);
    if (s.startsWith('state.')) return () => s.slice(6).split('.').reduce((o, k) => o?.[k], game.state);
    if (s.startsWith('tune.')) return () => game.tune[s.slice(5)];
    if (s.startsWith('count:')) return () => game.count(s.slice(6));
    if (/^player\.[xyz]$/.test(s)) return () => game.player?.pos[s.slice(7)] ?? null;
    if (s === 't') return () => game.t;
    throw new Error(`signals.json read "${s}": use state.NAME, tune.NAME, count:TAG, player.x|y|z or t`);
  };
  for (const id of [...game.signals.watches.keys()]) game.signals.unwatch(id);
  for (const w of spec.watches ?? []) {
    const m = /^\s*(<=|>=|==|!=|<|>)\s*(-?[\d.]+)\s*$/.exec(w.when ?? '');
    if (w.when && !m) throw new Error(`signals.json watch ${w.id} when "${w.when}": like "< 3" or "> 20"`);
    game.signals.watch({ id: w.id, read: reader(w.read), on: w.on ?? 'edge', every: w.every, eps: w.eps, note: w.note, cooldown: w.cooldown, when: m ? (v) => ops[m[1]](v, Number(m[2])) : undefined });
  }
  for (const f of game.signals.filters.filter((f) => f.fromFile)) game.signals.removeFilter(f.id);
  for (const f of spec.filters ?? []) game.signals.addFilter({ ...f, fromFile: true });
  return { watches: (spec.watches ?? []).length, filters: (spec.filters ?? []).length };
}

export function systemOf(ns, rel) {
  const fn = ns?.default ?? ns?.update;
  if (typeof fn !== 'function') throw new Error(`${rel}: export a function: export default function update(g, dt) { ... }`);
  return fn;
}

export function parseManifest(text) {
  let m;
  try { m = JSON.parse(text); } catch (e) { throw new Error(`game.json is not JSON: ${e.message}`); }
  if (!m || typeof m !== 'object') throw new Error('game.json must be an object');
  return m;
}
