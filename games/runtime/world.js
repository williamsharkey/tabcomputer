// tabgame world (docs/GAMESTUDIO.md): entities, tags, queries, the keyed setup diff
// and snapshots. The world belongs to the runtime, not to a game's modules, so a
// module swap never loses it. No three.js here: an entity's `obj` is attached by
// render.js when there is a scene.

/** A seeded random generator (mulberry32): the same seed gives the same game. */
export function seededRandom(seed = 1) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.state = () => s;
  next.setState = (v) => { s = v >>> 0; };
  return next;
}

/** A small 3-vector: entities' pos, vel, rot (radians around y unless set) and scale. */
export class Vec3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  add(v, k = 1) { this.x += v.x * k; this.y += v.y * k; this.z += v.z * k; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  scale(k) { this.x *= k; this.y *= k; this.z *= k; return this; }
  len() { return Math.hypot(this.x, this.y, this.z); }
  len2d() { return Math.hypot(this.x, this.z); }
  norm() { const l = this.len(); if (l > 0) this.scale(1 / l); return this; }
  clone() { return new Vec3(this.x, this.y, this.z); }
  dist(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  dist2d(v) { return Math.hypot(this.x - v.x, this.z - v.z); }
  toArray() { return [this.x, this.y, this.z]; }
}

export const vec = (a) => (a instanceof Vec3 ? a.clone() : Array.isArray(a) ? new Vec3(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0) : typeof a === 'object' && a ? new Vec3(a.x ?? 0, a.y ?? 0, a.z ?? 0) : new Vec3());

const round = (n) => Math.round(n * 1000) / 1000;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let nextId = 1;

/**
 * An entity: plain data an agent can read and write.
 *   id, prefab, key (setup entities), tags (Set), pos, vel, rot, scale (Vec3),
 *   radius (for overlap tests), data (anything the game keeps), alive.
 */
export class Entity {
  constructor(prefab, spec = {}) {
    this.id = nextId++;
    this.prefab = prefab;
    this.key = spec.key ?? null;
    this.tags = new Set(spec.tags ?? []);
    this.pos = vec(spec.pos);
    this.vel = vec(spec.vel);
    this.rot = vec(spec.rot);
    this.scale = spec.scale === undefined ? new Vec3(1, 1, 1) : typeof spec.scale === 'number' ? new Vec3(spec.scale, spec.scale, spec.scale) : vec(spec.scale);
    this.radius = spec.radius ?? 0.5;
    this.data = { ...(spec.data ?? {}) };
    this.gravity = spec.gravity ?? 0;
    this.alive = true;
    this.age = 0;
    this.obj = null;
  }
  has(tag) { return this.tags.has(tag); }
}

/** The fields of a spawn that come from the author (setup.js), for the three-way merge. */
const AUTHORED = ['pos', 'rot', 'scale', 'vel', 'data', 'tags', 'radius'];
function authoredOf(spec) {
  const out = {};
  for (const k of AUTHORED) if (spec[k] !== undefined) out[k] = k === 'tags' ? [...spec[k]] : JSON.parse(JSON.stringify(spec[k]));
  return out;
}

export class World {
  constructor({ prefabs = {}, onSpawn = null, onRemove = null } = {}) {
    this.entities = new Map();
    this.byKey = new Map();
    this.prefabs = prefabs;
    this.onSpawn = onSpawn;
    this.onRemove = onRemove;
    /** key → the authored spec it was last spawned or merged with */
    this.authored = new Map();
    /** keys play removed (mowed grass, killed enemies): a setup edit doesn't bring them back unless it changes them */
    this.gone = new Map();
  }

  /** Make an entity from a prefab (prefabs.js) and overrides. */
  spawn(prefab, spec = {}) {
    const p = this.prefabs[prefab] ?? {};
    if (!this.prefabs[prefab] && prefab !== '_') throw new Error(`no prefab "${prefab}" (prefabs.js has: ${Object.keys(this.prefabs).join(', ') || 'none'})`);
    if (spec.key && this.byKey.has(spec.key)) return this.byKey.get(spec.key);
    const merged = {
      tags: [...(p.tags ?? []), ...(spec.tags ?? [])],
      radius: spec.radius ?? p.radius,
      gravity: spec.gravity ?? p.gravity,
      data: { ...(p.data ?? {}), ...(spec.data ?? {}) },
      pos: spec.pos, vel: spec.vel, rot: spec.rot, scale: spec.scale ?? p.scale, key: spec.key,
    };
    const e = new Entity(prefab, merged);
    this.entities.set(e.id, e);
    if (e.key) { this.byKey.set(e.key, e); this.authored.set(e.key, authoredOf(spec)); }
    this.onSpawn?.(e);
    return e;
  }

  remove(e) {
    if (!e || !this.entities.has(e.id)) return;
    e.alive = false;
    this.entities.delete(e.id);
    if (e.key && this.byKey.get(e.key) === e) { this.byKey.delete(e.key); this.gone.set(e.key, this.authored.get(e.key)); this.authored.delete(e.key); }
    this.onRemove?.(e);
  }

  /** Every live entity with this tag (or prefab name), or every entity. */
  all(tag) {
    const out = [];
    for (const e of this.entities.values()) if (!tag || e.tags.has(tag) || e.prefab === tag) out.push(e);
    return out;
  }
  each(tag, fn) { for (const e of this.all(tag)) if (e.alive) fn(e); }
  first(tag) { for (const e of this.entities.values()) if (e.tags.has(tag) || e.prefab === tag) return e; return null; }
  count(tag) { let n = 0; for (const e of this.entities.values()) if (!tag || e.tags.has(tag) || e.prefab === tag) n++; return n; }

  /** Entities with `tag` within `r` of `e` (on the ground plane unless `3d`), nearest first. */
  near(e, tag, r = Infinity, { three = false } = {}) {
    const p = e.pos ?? e;
    const out = [];
    for (const o of this.entities.values()) {
      if (o === e || !(o.tags.has(tag) || o.prefab === tag)) continue;
      const d = three ? o.pos.dist(p) : o.pos.dist2d(p);
      if (d <= r) out.push([d, o]);
    }
    out.sort((a, b) => a[0] - b[0]);
    return out.map((x) => x[1]);
  }
  nearest(e, tag, r = Infinity) { return this.near(e, tag, r)[0] ?? null; }

  /** Entities with `tag` whose radius overlaps e's (ground plane). */
  touching(e, tag) {
    const out = [];
    for (const o of this.entities.values()) {
      if (o === e || !(o.tags.has(tag) || o.prefab === tag)) continue;
      if (o.pos.dist2d(e.pos) <= o.radius + e.radius && Math.abs(o.pos.y - e.pos.y) <= Math.max(o.radius, e.radius) * 2 + 0.5) out.push(o);
    }
    return out;
  }

  /**
   * The keyed setup diff (an edited setup.js): `specs` are this run's keyed spawns.
   * For each key: absent → spawn; present → the three-way merge: a field the author
   * did not change keeps its live value (play moved it), a field they changed takes
   * the new value. Keys the setup no longer makes are removed. Unkeyed entities
   * (spawned by systems) are left alone. Returns { added, merged, removed }.
   */
  applySetup(specs) {
    const seen = new Set();
    let added = 0, merged = 0, removed = 0;
    for (const [prefab, spec] of specs) {
      if (!spec.key) { this.spawn(prefab, spec); added++; continue; }
      seen.add(spec.key);
      const e = this.byKey.get(spec.key);
      const now = authoredOf(spec);
      if (!e) {
        if (this.gone.has(spec.key) && same(this.gone.get(spec.key), now)) continue; // removed by play, unchanged by the author
        this.gone.delete(spec.key);
        this.spawn(prefab, spec); added++; continue;
      }
      if (e.prefab !== prefab) { this.remove(e); this.spawn(prefab, spec); added++; continue; }
      const before = this.authored.get(spec.key) ?? {};
      for (const k of AUTHORED) {
        if (same(before[k], now[k])) continue;
        if (now[k] === undefined) continue;
        if (k === 'tags') e.tags = new Set([...(this.prefabs[prefab]?.tags ?? []), ...now.tags]);
        else if (k === 'data') Object.assign(e.data, now.data);
        else if (k === 'radius') e.radius = now.radius;
        else if (k === 'scale' && typeof now.scale === 'number') e.scale.set(now.scale, now.scale, now.scale);
        else e[k] = vec(now[k]);
      }
      this.authored.set(spec.key, now);
      merged++;
    }
    for (const [key, e] of [...this.byKey]) if (!seen.has(key)) { this.remove(e); this.gone.delete(key); removed++; }
    for (const key of [...this.gone.keys()]) if (!seen.has(key)) this.gone.delete(key);
    return { added, merged, removed };
  }

  /** The world as JSON (snapshot, `/game`, share links). */
  snapshot({ exact = false } = {}) {
    const r = exact ? (n) => n : round;
    return [...this.entities.values()].map((e) => ({
      id: e.id, prefab: e.prefab, key: e.key, tags: [...e.tags],
      pos: e.pos.toArray().map(r), vel: e.vel.toArray().map(r), rot: e.rot.toArray().map(r), scale: e.scale.toArray().map(r),
      radius: e.radius, gravity: e.gravity, data: JSON.parse(JSON.stringify(e.data)), age: r(e.age),
    }));
  }

  /** Put entities back from a snapshot (refresh with a keep-list, restore). */
  restore(list, { only = null } = {}) {
    let n = 0;
    for (const s of list) {
      if (only && !only(s)) continue;
      const e = this.spawn(this.prefabs[s.prefab] ? s.prefab : '_', { ...s });
      e.prefab = s.prefab;
      e.age = s.age ?? 0;
      n++;
    }
    return n;
  }

  clear() { for (const e of [...this.entities.values()]) this.remove(e); this.gone.clear(); }
}
