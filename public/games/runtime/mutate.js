// Tile mode (docs/GAMESTUDIO.md "Tiles"): variants of a game. Cheap mutations
// change data only (tunables, palette, sounds, music) and cost no model call;
// agent mutations change code and come from the agents. A behavior fingerprint
// from a bot run keeps near-duplicates off the grid. nextBatch() plans a batch
// from what the person pinned, promoted and trashed.
import { seededRandom } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToHex([h, s, l]) {
  const f = (n) => { const k = (n + h * 12) % 12; const a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
}

/** The mutation kinds: each takes the game's data and a random function, returns a description. */
export const MUTATIONS = {
  /** 1–3 tunables scaled by 0.6–1.6 */
  tunables(d, r) {
    const keys = Object.keys(d.manifest.tunables ?? {}).filter((k) => typeof d.manifest.tunables[k] === 'number');
    if (!keys.length) return null;
    const out = [];
    for (let i = 0; i < 1 + Math.floor(r() * 3); i++) {
      const k = keys[Math.floor(r() * keys.length)];
      const v = d.manifest.tunables[k];
      const nv = Math.round(v * (0.6 + r()) * 100) / 100;
      d.manifest.tunables[k] = Number.isInteger(v) && Math.abs(v) >= 3 ? Math.max(1, Math.round(nv)) : nv;
      out.push(`${k} ${v}→${d.manifest.tunables[k]}`);
    }
    return out.join(', ');
  },
  /** the palette's hue turned, or its lightness shifted */
  palette(d, r) {
    const p = d.style?.palette;
    if (!Array.isArray(p) || !p.length) return null;
    const turn = r() < 0.5 ? (r() * 0.6 + 0.2) : 0;
    const light = turn ? 0 : (r() - 0.5) * 0.3;
    d.style = { ...d.style, palette: p.map((c, i) => (i === 7 && !turn ? c : hslToHex(((h) => [(h[0] + turn) % 1, h[1], clamp(h[2] + light, 0.05, 0.95)])(hexToHsl(c))))) };
    return turn ? `palette hue +${Math.round(turn * 360)}°` : `palette ${light > 0 ? 'lighter' : 'darker'}`;
  },
  /** sounds pitched and stretched */
  sounds(d, r) {
    const names = Object.keys(d.sfx ?? {});
    if (!names.length) return null;
    const k = 0.7 + r() * 0.8, stretch = 0.7 + r() * 0.8;
    d.sfx = Object.fromEntries(names.map((n) => {
      const s = { ...d.sfx[n] };
      if (typeof s.freq === 'number') s.freq = Math.round(s.freq * k);
      if (s.decay) s.decay = Math.round(s.decay * stretch * 1000) / 1000;
      return [n, s];
    }));
    return `sounds pitch ×${k.toFixed(2)}, length ×${stretch.toFixed(2)}`;
  },
  /** music tempo changed, a track's pattern rotated */
  music(d, r) {
    if (!d.music) return null;
    const m = JSON.parse(JSON.stringify(d.music));
    m.bpm = clamp(Math.round(m.bpm * (0.8 + r() * 0.45)), 60, 200);
    const t = m.tracks?.[Math.floor(r() * (m.tracks?.length ?? 0))];
    if (t) { const key = t.notes ? 'notes' : 'pattern'; const cells = String(t[key]).trim().split(/\s+/); const by = 1 + Math.floor(r() * 3); t[key] = [...cells.slice(by), ...cells.slice(0, by)].join(' '); }
    d.music = m;
    return `music ${d.music.bpm} bpm${t ? `, ${t.inst} shifted` : ''}`;
  },
};

/** A cheap variant of a game's data (manifest, style, sfx, music): { data, changes } */
export function cheapVariant(data, seed, kinds = Object.keys(MUTATIONS)) {
  const r = seededRandom(seed);
  const d = JSON.parse(JSON.stringify({ manifest: data.manifest, style: data.style ?? {}, sfx: data.sfx ?? {}, music: data.music ?? null }));
  const changes = [];
  const pool = [...kinds];
  const n = 1 + Math.floor(r() * 2);
  for (let i = 0; i < n && pool.length; i++) {
    const k = pool.splice(Math.floor(r() * pool.length), 1)[0];
    const c = MUTATIONS[k](d, r);
    if (c) changes.push(c);
  }
  return { data: d, changes };
}

/** A game's behavior from a bot run's stats, as numbers to compare. */
export function fingerprint(stats) {
  const n = (v) => Math.log1p(Math.max(0, Number(v) || 0));
  const ents = Object.values(stats.entities ?? {}).reduce((a, b) => a + b, 0);
  const events = Object.values(stats.events ?? {}).reduce((a, b) => a + b, 0);
  const sounds = Object.values(stats.sfx ?? {}).reduce((a, b) => a + b, 0);
  return [n(stats.state?.score), n(stats.travel), n(ents), n(events), n(sounds), stats.over ? 1 : 0, n(stats.t)];
}
export const distance = (a, b) => Math.hypot(...a.map((x, i) => x - (b[i] ?? 0)));

/** True when `fp` is within `min` of any fingerprint already on the grid. */
export function tooClose(fp, others, min = 0.35) { return others.some((o) => distance(fp, o) < min); }

/**
 * Plan the next batch. tiles: [{ id, pinned, promoted, trashed }]; size: grid size;
 * agentSlots: how many slots go to agents (code changes); the rest are cheap.
 * Pinned tiles stay as they are. Parents are the promoted ones, else the kept ones.
 * Two or more promoted parents also get a cross (combine) slot.
 */
export function nextBatch(tiles, { size = 8, agentSlots = 2, seed = 1, direction = '' } = {}) {
  const r = seededRandom(seed);
  const pinned = tiles.filter((t) => t.pinned);
  const promoted = tiles.filter((t) => t.promoted && !t.pinned);
  const kept = tiles.filter((t) => !t.trashed && !t.pinned);
  const parents = promoted.length ? promoted : kept.length ? kept : pinned;
  const plan = pinned.map((t) => ({ kind: 'pinned', from: [t.id] }));
  const free = Math.max(0, size - plan.length);
  const agents = Math.min(agentSlots, free);
  if (promoted.length >= 2 && plan.length < size) plan.push({ kind: 'cross', from: promoted.slice(0, 3).map((t) => t.id), direction });
  for (let i = 0; plan.length < size; i++) {
    const p = parents[Math.floor(r() * parents.length)] ?? null;
    const agent = i < agents;
    plan.push({ kind: agent ? 'agent' : 'cheap', from: p ? [p.id] : [], seed: Math.floor(r() * 1e9), direction });
  }
  return plan.slice(0, size);
}
