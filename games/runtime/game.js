// tabgame core (docs/GAMESTUDIO.md): the object a game's systems get (`g`), the
// fixed-step loop, and the host side: hot swaps, refresh, snapshots, stats.
// The world, clock, input, audio and HUD belong to the Game, never to a game's
// modules, so swapping a module keeps everything the player sees.
import { World, Vec3, seededRandom } from './world.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Hud } from './hud.js';
import { Fx } from './fx.js';
import { Signals } from './signals.js';

const STEP = 1 / 60;

export class Game {
  /**
   * manifest: game.json; modules: { prefabs, setup, systems: [[path, fn]], sfx, music, style }
   * opts: { view (render.js View) | null, document, hudParent, audioCtx, seed, send (signals out), now,
   *         store: { load() → JSON string | null, save(json) } for g.saved (a browser: localStorage) }
   */
  constructor(manifest, modules, opts = {}) {
    this.manifest = manifest;
    this.opts = opts;
    this.frame = 0;
    this.t = 0;
    this.dt = STEP;
    this.acc = 0;
    this.timescale = 1;
    this.paused = false;
    this.seed = opts.seed ?? 1;
    this.rand = seededRandom(this.seed);
    this.view = opts.view ?? null;
    this.palette = modules.style?.palette ?? manifest.palette ?? [];
    this.prefabs = modules.prefabs ?? {};
    this.world = new World({
      prefabs: this.prefabs,
      onSpawn: (e) => { if (this.view && e.prefab !== '_') this.view.attach(e, this.prefabs[e.prefab], this.palette); },
      onRemove: (e) => { if (this.view) this.view.detach(e); },
    });
    this.input = new Input(manifest.inputs ?? {});
    this.audio = new Audio({ ctx: opts.audioCtx ?? null, now: () => this.t });
    this.audio.setSfx(modules.sfx ?? {});
    if (modules.music) this.audio.setMusic(modules.music);
    this.hud = new Hud(opts.document ?? null, opts.hudParent ?? null);
    /** game feel the runtime draws: g.fx.burst, g.fx.shake, g.fx.flash (fx.js) */
    this.fx = new Fx();
    if (this.view) this.view.fx = this.fx;
    this.signals = new Signals({ send: opts.send ?? (() => {}), now: () => this.t, intervals: opts.intervals });
    this.tune = { ...(manifest.tunables ?? {}) };
    this.state = JSON.parse(JSON.stringify(manifest.state ?? {}));
    /** Kept across restarts and (with a store) reloads: best scores, unlocked levels. Plain JSON values. */
    this.saved = (() => { try { return JSON.parse(opts.store?.load() ?? '{}') ?? {}; } catch { return {}; } })();
    this.savedJson = JSON.stringify(this.saved);
    this.events = {};
    this.handlers = new Map();
    this.systems = [];        // { path, name, fn, prev, throws: [] , quarantined }
    this.setup = modules.setup ?? (() => {});
    /** bot.js: the game's own bot (g) => sets inputs, if it has one */
    this.botFn = modules.bot ?? null;
    this.over = null;
    this.travel = 0;
    this.edits = [];          // what each hot update cost (the edit badge)
    if (this.view && manifest.camera) this.view.rig = { ...this.view.rig, ...manifest.camera };
    if (this.view && manifest.sky !== undefined) this.view.setSky(manifest.sky, this.palette);
    for (const [path, fn] of modules.systems ?? []) this.systems.push(this.makeSystem(path, fn));
    this.runSetup();
  }

  makeSystem(path, fn) {
    if (typeof fn !== 'function') throw new Error(`${path}: a system must export a function (export default function update(g, dt) {...})`);
    return { path, name: path.split('/').pop().replace(/\.m?js$/, ''), fn, prev: null, throws: [], quarantined: false };
  }

  runSetup() {
    const specs = [];
    // setup sees the whole game, but its spawns are collected for the keyed diff
    const collect = Object.create(this);
    collect.spawn = (prefab, spec = {}) => { specs.push([prefab, spec]); return null; };
    this.setup(collect);
    // unkeyed setup spawns get keys by order, so an edited setup diffs instead of duplicating
    const counts = {};
    for (const [prefab, spec] of specs) if (!spec.key) { counts[prefab] = (counts[prefab] ?? 0) + 1; spec.key = `${prefab}#${counts[prefab]}`; }
    return this.world.applySetup(specs);
  }

  // ── what systems see (g) ──
  api() { return this; }
  spawn(prefab, spec) { return this.world.spawn(prefab, spec); }
  remove(e) { this.world.remove(e); }
  all(tag) { return this.world.all(tag); }
  each(tag, fn) { this.world.each(tag, fn); }
  first(tag) { return this.world.first(tag); }
  count(tag) { return this.world.count(tag); }
  near(e, tag, r) { return this.world.near(e, tag, r); }
  nearest(e, tag, r) { return this.world.nearest(e, tag, r); }
  touching(e, tag) { return this.world.touching(e, tag); }
  get player() { return this.world.first('player'); }
  /** The move axis as a ground-plane direction: up/W is -z, right/D is +x. */
  moveDir(action = 'move') { const a = this.input.axis(action); return new Vec3(a.x, 0, -a.y); }
  vec(x, y, z) { return new Vec3(x, y, z); }
  random(min = 0, max = 1) { return min + this.rand() * (max - min); }
  pick(list) { return list[Math.floor(this.rand() * list.length)]; }
  emit(name, payload) { this.events[name] = (this.events[name] ?? 0) + 1; for (const fn of this.handlers.get(name) ?? []) fn(payload); }
  on(name, fn) { if (!this.handlers.has(name)) this.handlers.set(name, []); this.handlers.get(name).push(fn); }
  sfx(name, opts) { return this.audio.play(name, opts); }
  log(msg) { this.signals.report({ kind: 'warning', level: 'info', message: String(msg) }); }
  /** g.saved to the store when it changed (every half second, and when the game ends) */
  persist() { const j = JSON.stringify(this.saved); if (j !== this.savedJson) { this.savedJson = j; try { this.opts.store?.save(j); } catch { /* full or private */ } } }
  /**
   * Game over: the end screen says the reason, the score and the best score (kept in
   * g.saved.best), and R or Play again starts over. Games call this; they draw no end screen.
   */
  end(reason = 'over') {
    if (this.over) return;
    this.over = reason; this.state.over = reason;
    const score = typeof this.state.score === 'number' ? Math.round(this.state.score * 100) / 100 : null;
    let line = '';
    if (score !== null) {
      const best = this.saved.best;
      const record = typeof best !== 'number' || score > best;
      if (record) this.saved.best = score;
      line = `score ${score}${record && score > 0 ? ' · a new best!' : ` · best ${this.saved.best}`}\n`;
    }
    this.persist();
    this.emit('over', reason);
    this.hud.message(`${String(reason).toUpperCase()}\n${line}${this.touch ? '' : 'press R to play again'}`, 9999, this.t);
  }
  /** Start over: the level from setup, the state from game.json (R after the game ends). */
  restart() { this.hud.messages = []; this.fx.clear(); this.t = 0; return this.refresh({ keep: [], state: false }); }

  // ── the loop ──
  /** Advance real time `dt` (seconds) in fixed steps. */
  tick(dt) {
    if (this.paused) { this.render(); return 0; }
    this.acc += Math.min(dt, 0.25) * this.timescale;
    let n = 0;
    while (this.acc >= STEP) { this.step(); this.acc -= STEP; n++; }
    this.render();
    return n;
  }

  step() {
    this.frame++;
    this.t += STEP;
    this.opts.beforeStep?.(this);
    this.input.step(this.frame);
    const p0 = this.player?.pos.clone();
    for (const s of this.systems) {
      if (s.quarantined) continue;
      try { s.fn(this, STEP); }
      catch (err) { this.systemThrew(s, err); }
    }
    for (const e of this.world.entities.values()) {
      e.age += STEP;
      if (e.gravity) { e.vel.y -= e.gravity * STEP; }
      if (e.vel.x || e.vel.y || e.vel.z) e.pos.add(e.vel, STEP);
      if (e.gravity && e.pos.y <= 0) { e.pos.y = 0; if (e.vel.y < 0) e.vel.y = 0; e.grounded = true; } else if (e.gravity) e.grounded = false;
      if (!Number.isFinite(e.pos.x + e.pos.y + e.pos.z)) {
        this.signals.report({ kind: 'error', message: `NaN position on ${e.prefab} ${e.key ?? e.id}`, source: 'physics' });
        e.pos.set(0, 0, 0); e.vel.set(0, 0, 0);
      }
    }
    this.fx.step(STEP);
    const p1 = this.player?.pos;
    if (this.frame % 30 === 0) this.persist();
    if (p0 && p1) this.travel += p1.dist2d(p0);
    this.audio.tick();
    this.signals.step();
  }

  systemThrew(s, err) {
    this.signals.report({ kind: 'error', message: `${s.name}: ${err?.message ?? err}`, stack: err?.stack, source: s.path });
    s.throws.push(this.frame);
    s.throws = s.throws.filter((f) => this.frame - f <= 60);
    if (s.throws.length >= 2) {
      // quarantine: back to the last version that ran, else off
      if (s.prev) { s.fn = s.prev; s.prev = null; s.throws = []; this.signals.report({ kind: 'warning', message: `${s.name}: reverted to its previous version after it threw twice`, source: s.path, fatal: true }); }
      else { s.quarantined = true; this.signals.report({ kind: 'error', message: `${s.name}: turned off after it threw twice`, source: s.path, fatal: true }); }
    }
  }

  render() {
    this.hud.draw(this.t, this.fx);
    if (!this.view) return;
    this.view.drawFx(this.fx, this.palette);
    for (const e of this.world.entities.values()) this.view.sync(e);
    const rig = this.view.rig;
    this.view.updateCamera(rig.target ? this.world.first(rig.target) : null, STEP, this.t);
    if (!this.opts.noDraw) this.view.render(this.opts.viewport ?? null);
  }

  /** Run `seconds` of game time headless (tests, bots, the canary). `bot(g)` sets input each step. */
  run(seconds, bot = null) {
    const steps = Math.round(seconds / STEP);
    for (let i = 0; i < steps; i++) { bot?.(this); this.step(); }
    this.render();
    return this.stats();
  }

  // ── hot updates (each returns { level, ms }) ──
  timed(level, fn) { const t0 = performance.now(); const detail = fn(); const r = { level, ms: Math.round((performance.now() - t0) * 100) / 100, ...(detail ?? {}) }; this.edits.push(r); return r; }

  swapSystem(path, fn) {
    return this.timed('system', () => {
      const s = this.systems.find((x) => x.path === path);
      if (!s) { this.systems.push(this.makeSystem(path, fn)); return { added: path }; }
      if (typeof fn !== 'function') throw new Error(`${path}: a system must export a function`);
      s.prev = s.fn; s.fn = fn; s.throws = []; s.quarantined = false;
      return { swapped: path };
    });
  }
  setSystems(list) {
    return this.timed('system', () => {
      const keep = new Map(this.systems.map((s) => [s.path, s]));
      this.systems = list.map(([path, fn]) => { const s = keep.get(path); if (s && fn === undefined) return s; if (s) { s.prev = s.fn; s.fn = fn; return s; } return this.makeSystem(path, fn); });
      return { systems: this.systems.length };
    });
  }
  setTunables(t) { return this.timed('tunable', () => { Object.assign(this.tune, t); return { tunables: Object.keys(t).length }; }); }
  setPrefabs(prefabs) {
    return this.timed('prefab', () => {
      const changed = Object.keys(prefabs).filter((k) => JSON.stringify(prefabs[k]) !== JSON.stringify(this.prefabs[k]));
      this.prefabs = prefabs; this.world.prefabs = prefabs;
      let rebuilt = 0;
      if (this.view) for (const k of changed) rebuilt += this.view.rebuild(this.world.entities.values(), k, prefabs[k], this.palette);
      return { changed, rebuilt };
    });
  }
  setSetup(fn) { return this.timed('setup', () => { this.setup = fn; return this.runSetup(); }); }
  setStyle(style) {
    return this.timed('style', () => {
      this.palette = style?.palette ?? this.palette;
      if (this.view) { this.view.repaint(this.palette); if (this.manifest.sky !== undefined) this.view.setSky(this.manifest.sky, this.palette); }
      return { colors: this.palette.length };
    });
  }
  setSfx(table) { return this.timed('sound', () => { this.audio.setSfx(table); return { sounds: Object.keys(table ?? {}).length }; }); }
  setMusic(score) { return this.timed('music', () => { this.audio.setMusic(score); return { bpm: score?.bpm }; }); }
  setCamera(cam) { return this.timed('camera', () => { if (this.view) this.view.rig = { ...this.view.rig, ...cam }; return {}; }); }

  /**
   * Refresh Scene: rebuild the world from setup, keeping the named tags (player,
   * camera is kept by the view) and the game state unless `state: false`.
   */
  refresh({ keep = ['player'], state = true } = {}) {
    return this.timed('refresh', () => {
      const snap = this.world.snapshot({ exact: true });
      const kept = snap.filter((s) => keep.some((k) => s.tags.includes(k) || s.prefab === k));
      const savedState = state ? JSON.parse(JSON.stringify(this.state)) : null;
      this.world.clear();
      this.world.authored.clear();
      this.over = null;
      this.state = savedState ?? JSON.parse(JSON.stringify(this.manifest.state ?? {}));
      delete this.state.over;
      this.runSetup();
      // kept entities replace their fresh setup copies (same key) so they stay where they were
      for (const s of kept) {
        const fresh = s.key ? this.world.byKey.get(s.key) : null;
        if (fresh) { fresh.pos.set(...s.pos); fresh.vel.set(...s.vel); fresh.rot.set(...s.rot); Object.assign(fresh.data, s.data); }
        else this.world.restore([s]);
      }
      return { kept: kept.length, entities: this.world.entities.size };
    });
  }

  snapshot() {
    return { v: 1, id: this.manifest.id, frame: this.frame, t: this.t, rand: this.rand.state(), state: JSON.parse(JSON.stringify(this.state)), tune: { ...this.tune }, entities: this.world.snapshot({ exact: true }), camera: this.view ? this.view.camPos.toArray() : null };
  }
  restore(snap) {
    this.world.clear(); this.world.authored.clear();
    this.world.restore(snap.entities);
    this.frame = snap.frame; this.t = snap.t; this.rand.setState(snap.rand);
    this.state = JSON.parse(JSON.stringify(snap.state)); Object.assign(this.tune, snap.tune);
    if (snap.camera && this.view) this.view.camPos.set(...snap.camera);
  }

  /**
   * What a player sees at the start (game test prints it): the view's make-up, and warnings for
   * a start a person would find broken: facing a wall, the player out of view, only sky.
   */
  firstLook() {
    if (!this.view) return null;
    for (const e of this.world.entities.values()) this.view.sync(e);
    const rig = this.view.rig;
    this.view.updateCamera(rig.target ? this.world.first(rig.target) : null, 10, this.t);
    const byId = new Map([...this.world.entities.values()].map((e) => [e.id, e]));
    const parts = this.view.composition((id) => byId.get(id)?.prefab);
    const warnings = [];
    const [top, share] = parts[0] ?? [];
    const topTags = this.prefabs[top]?.tags ?? [];
    void topTags;
    if (parts.blocked >= 0.8) warnings.push(`something is right in front of the camera at the start (${top} ${Math.round(share * 100)}% of the view): the player faces a wall, or the camera is inside something (turn the player in setup.js or move the camera)`);
    // only for a camera looking out (from straight above, the background is the floor: a sea, a night)
    const lookingDown = -this.view.camera.matrixWorld.elements[9] < -0.7;
    if (top === 'sky' && share >= 0.85 && !lookingDown) warnings.push('the start view is almost all sky: the camera misses the level');
    const p = this.player;
    if (p && !['fps'].includes(rig.rig) && !this.view.sees(p.pos)) warnings.push('the player is not in view at the start (camera height, distance or target)');
    for (const w of blendsIn(this.prefabs, this.palette, new Set([...this.world.entities.values()].map((e) => e.prefab)))) warnings.push(w);
    return { parts, warnings };
  }

  /** What tests, bots, `game state` and the tile badges read. */
  stats() {
    const byPrefab = {};
    for (const e of this.world.entities.values()) byPrefab[e.prefab] = (byPrefab[e.prefab] ?? 0) + 1;
    return {
      id: this.manifest.id, t: Math.round(this.t * 100) / 100, frames: this.frame,
      state: JSON.parse(JSON.stringify(this.state)), saved: JSON.parse(JSON.stringify(this.saved)), over: this.over, entities: byPrefab,
      events: { ...this.events }, sfx: { ...this.audio.plays }, fx: { ...this.fx.counts }, travel: Math.round(this.travel * 10) / 10,
      player: this.player ? this.player.pos.toArray().map((n) => Math.round(n * 100) / 100) : null,
      errors: [...this.signals.groups.values()].filter((g) => g.kind === 'error').map((g) => ({ count: g.count, message: g.example, where: g.frames[0] ?? g.source })),
      quarantined: this.systems.filter((s) => s.quarantined).map((s) => s.path),
      render: this.view ? this.view.digest() : null,
    };
  }
}

// ── colors that blend into the ground (firstLook) ──
const rgbOf = (c, palette) => {
  const hex = String(typeof c === 'number' ? palette[c] ?? '' : c ?? '').replace('#', '');
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) return null;
  const f = hex.length === 3 ? hex.split('').map((x) => x + x).join('') : hex;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255);
};
const lumOf = (rgb) => rgb.reduce((s, c, i) => s + [0.2126, 0.7152, 0.0722][i] * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), 0);
/** The things that matter (player, enemies, hazards, pickups, goals) whose main color is close to the ground's, in brightness and in color: the vision judge's most common complaint. */
export function blendsIn(prefabs, palette, present) {
  const out = [];
  const ground = Object.entries(prefabs).find(([k, pf]) => present.has(k) && pf?.tags?.includes('ground'))?.[1];
  const G = ground && rgbOf((ground.parts ?? [ground])[0]?.color, palette);
  if (!G) return out;
  for (const [k, pf] of Object.entries(prefabs)) {
    if (!present.has(k) || !['player', 'enemy', 'hazard', 'pickup', 'goal'].some((t) => pf?.tags?.includes(t))) continue;
    // its biggest solid part is what the eye reads
    let main = null, big = -1;
    for (const q of pf.parts ?? [pf]) { const v = (q.size ?? [1]).reduce((a, b) => a * b, 1) * (q.shape === 'plane' || q.shape === 'ring' ? 0.01 : 1); if (v > big && (q.opacity ?? 1) >= 0.6) { big = v; main = q; } }
    const C = main && rgbOf(main.color, palette);
    if (!C) continue;
    const glows = (pf.parts ?? [pf]).some((q) => q.emissive !== undefined);
    const [hi, lo] = [lumOf(G), lumOf(C)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05), d = Math.hypot(G[0] - C[0], G[1] - C[1], G[2] - C[2]);
    if (glows ? d < 0.25 && ratio < 1.5 : d < 0.45 && ratio < 1.7) out.push(`${k} blends into the ground (its color is close to the ground's): change its color or the ground's in prefabs.js or style.json`);
  }
  return out;
}
