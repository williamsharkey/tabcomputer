// tabgame signals (docs/GAMESTUDIO.md "Signals"): what agents hear about a running
// game, compressed. Raw events never reach a model: they are fingerprinted into
// groups ("same shape, one thing different"), passed through filters that count
// what they catch, and sent as digests at most once per channel interval. A new
// shape and anything fatal go out at once; a filter can never hide them.

/** A message as a template: variable parts (numbers, ids, quoted text, hex, paths' line:col) become typed slots. */
export function templateOf(message) {
  const slots = [];
  const take = (kind) => (m) => { slots.push([kind, m]); return `<${kind}>`; };
  let t = String(message);
  t = t.replace(/(["'`])(?:(?!\1).){1,80}\1/g, take('str'));
  t = t.replace(/\b0x[0-9a-f]+\b/gi, take('hex'));
  t = t.replace(/\b[a-z]+[_-]\d+\b/gi, take('id'));
  t = t.replace(/-?\b\d+(?:\.\d+)?(?:e[-+]?\d+)?\b/gi, take('num'));
  return { template: t, slots };
}

/** The top frames of a stack as "file:function", line numbers dropped (they move with edits). */
export function framesOf(stack, n = 3) {
  if (!stack) return [];
  const out = [];
  for (const line of String(stack).split('\n').slice(1)) {
    const m = /at\s+(?:(\S+)\s+\()?(?:.*\/)?([^/\s)]+?)(?::\d+){0,2}\)?\s*$/.exec(line.trim());
    if (m) out.push(`${m[2]}:${m[1] ?? '?'}`);
    if (out.length >= n) break;
  }
  return out;
}

function hash(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}

/** Per-slot statistics: how many distinct values, the commonest, numeric range. */
class SlotStats {
  constructor(kind) { this.kind = kind; this.counts = new Map(); this.distinct = 0; this.overflow = false; this.min = Infinity; this.max = -Infinity; this.first = null; this.last = null; }
  add(v) {
    if (this.first === null) this.first = v;
    this.last = v;
    if (this.kind === 'num') { const n = Number(v); if (n < this.min) this.min = n; if (n > this.max) this.max = n; }
    if (this.counts.has(v)) this.counts.set(v, this.counts.get(v) + 1);
    else if (this.counts.size < 64) { this.counts.set(v, 1); this.distinct++; } else { this.overflow = true; this.distinct++; }
  }
  describe() {
    if (this.counts.size === 1 && !this.overflow) return null; // constant: in the template's example
    const top = [...this.counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v, n]) => `${v}×${n}`).join(' ');
    const range = this.kind === 'num' ? ` range ${this.min}…${this.max}` : ` ${this.first}…${this.last}`;
    return `${this.kind} ${this.overflow ? '≥' : ''}${this.distinct} distinct${range}${this.distinct > 3 ? '' : ` (${top})`}`;
  }
}

class Group {
  constructor(key, ev, tpl) {
    this.key = key; this.kind = ev.kind; this.level = ev.level; this.template = tpl.template;
    this.frames = ev.frames; this.example = ev.message; this.source = ev.source ?? null;
    this.count = 0; this.sinceDigest = 0; this.firstT = ev.t; this.lastT = ev.t;
    this.slots = tpl.slots.map(([k]) => new SlotStats(k));
    this.reported = false;
  }
  add(ev, tpl) {
    this.count++; this.sinceDigest++; this.lastT = ev.t;
    tpl.slots.forEach(([, v], i) => this.slots[i]?.add(v));
  }
}

/** A filter: { id, match: {key?, template?: regex string, kind?, level?, slot?: [i, regex]}, action, every?, rate?, until? } */
function filterMatches(f, g, tpl) {
  const m = f.match ?? {};
  if (m.key && m.key !== g.key) return false;
  if (m.kind && m.kind !== g.kind) return false;
  if (m.level && m.level !== g.level) return false;
  if (m.template && !new RegExp(m.template).test(g.template)) return false;
  if (m.slot && !new RegExp(m.slot[1]).test(String(tpl.slots[m.slot[0]]?.[1] ?? ''))) return false;
  return true;
}

/**
 * The hub. `send(channel, line)` delivers a digest line (to an agent's inbox, a
 * terminal, a file). `now()` is the game's clock in seconds (virtual in tests).
 */
export class Signals {
  constructor({ send = () => {}, now = () => performance.now() / 1000, intervals = {} } = {}) {
    this.send = send;
    this.now = now;
    this.intervals = { errors: 2, watches: 1, filters: 10, ...intervals };
    this.groups = new Map();
    this.filters = [];
    this.watches = new Map();
    this.lastFlush = {};
    this.pendingWatch = [];
    this.sent = { errors: 0, watches: 0, filters: 0 };
    this.raw = 0;
  }

  /** An error or warning: { kind: 'error'|'warning', message, stack?, source?, fatal? } */
  report(ev) {
    this.raw++;
    const t = this.now();
    const tpl = templateOf(ev.message);
    const frames = framesOf(ev.stack);
    const key = hash(`${ev.kind}|${tpl.template}|${frames.join('>')}`);
    let g = this.groups.get(key);
    const fresh = !g;
    if (!g) {
      // a merge filter folds this key into another group
      const merge = this.filters.find((f) => f.action === 'merge' && filterMatches(f, { key, kind: ev.kind, level: ev.level, template: tpl.template }, tpl));
      g = (merge && merge.into && this.groups.get(merge.into)) || new Group(key, { ...ev, frames, t }, tpl);
      this.groups.set(key, g);
    }
    g.add({ ...ev, t }, tpl);
    // filters (never for a new shape's first event or a fatal one)
    if (!fresh && !ev.fatal) {
      for (const f of this.filters) {
        if (f.until && t > f.until) continue;
        if (f.action === 'merge' || !filterMatches(f, g, tpl)) continue;
        f.caught++; f.sinceReport++; f.lastCaught = t;
        if (f.action === 'drop' || f.action === 'count') { g.sinceDigest--; return { key, filtered: f.id }; }
        if (f.action === 'sample' && (f.caught % (f.every ?? 10)) !== 0) { g.sinceDigest--; return { key, filtered: f.id }; }
        if (f.action === 'escalate') { this.send('escalate', this.line(g)); }
      }
    }
    if (fresh || ev.fatal) { g.reported = true; g.sinceDigest = 0; this.emit('errors', `${ev.fatal ? '[FATAL] ' : '[new] '}${this.line(g, true)}`); }
    return { key, fresh };
  }

  line(g, first = false) {
    const where = g.frames.length ? ` @ ${g.frames[0]}` : '';
    const n = first ? '' : `×${g.sinceDigest || g.count} `;
    const span = !first && g.lastT > g.firstT ? ` / ${(g.lastT - g.firstT).toFixed(1)}s` : '';
    const varies = g.slots.map((s, i) => { const d = s.describe(); return d ? `slot${i} ${d}` : null; }).filter(Boolean);
    return `[${g.kind} ${n}${span}] ${first ? g.example : g.template}${where}${varies.length && !first ? `  varies: ${varies.join('; ')}` : ''}  #${g.key}`;
  }

  /**
   * A watch: { id, read: () => value, when?: (v, prev) => bool, on: 'change'|'edge'|'every', every?: s, eps?: number, note? }
   * `when` turns the value into a condition; 'edge' fires when it becomes true.
   */
  watch(w) { this.watches.set(w.id, { on: 'edge', eps: 0, ...w, prev: undefined, cond: false, lastFire: -Infinity }); }
  unwatch(id) { this.watches.delete(id); }

  /** Called once per step by the runtime. */
  step() {
    const t = this.now();
    for (const w of this.watches.values()) {
      let v;
      try { v = w.read(); } catch (e) { this.report({ kind: 'error', message: `watch ${w.id}: ${e.message}`, stack: e.stack }); continue; }
      let fire = false;
      // an edge watch re-arms only after its cooldown (default 5 s), so a value hovering at the line doesn't flap
      if (w.on === 'edge') { const c = !!(w.when ? w.when(v, w.prev) : v); fire = c && !w.cond && t - w.lastFire >= (w.cooldown ?? 5); w.cond = c; }
      else if (w.on === 'change') fire = w.prev === undefined ? false : (typeof v === 'number' ? Math.abs(v - w.prev) > w.eps : JSON.stringify(v) !== JSON.stringify(w.prev));
      else if (w.on === 'every') fire = t - w.lastFire >= (w.every ?? 1);
      if (fire) { w.lastFire = t; this.pendingWatch.push(`[watch ${w.id}] ${w.note ? w.note + ' ' : ''}= ${JSON.stringify(v)} at t=${t.toFixed(1)}s`); }
      w.prev = typeof v === 'object' && v ? JSON.parse(JSON.stringify(v)) : v;
    }
    this.flush(t);
  }

  emit(channel, line) { this.sent[channel] = (this.sent[channel] ?? 0) + 1; this.send(channel, line); }

  /** Digests, throttled per channel. */
  flush(t = this.now(), force = false) {
    const due = (ch) => force || t - (this.lastFlush[ch] ?? -Infinity) >= this.intervals[ch];
    if (this.pendingWatch.length && due('watches')) {
      const lines = this.pendingWatch.splice(0);
      this.emit('watches', lines.length > 5 ? `${lines.slice(0, 5).join('\n')}\n… ${lines.length - 5} more watch events` : lines.join('\n'));
      this.lastFlush.watches = t;
    }
    if (due('errors')) {
      const lines = [];
      for (const g of this.groups.values()) if (g.sinceDigest > 0) { lines.push(this.line(g)); g.sinceDigest = 0; g.firstT = t; }
      if (lines.length) { this.emit('errors', lines.join('\n')); this.lastFlush.errors = t; }
    }
    if (this.filters.length && due('filters')) {
      const changed = this.filters.filter((f) => f.sinceReport > 0 || (f.caught === 0 && t - f.created > 600 && !f.flaggedIdle));
      if (changed.length) {
        this.emit('filters', `[filters ${this.intervals.filters}s] ` + changed.map((f) => {
          if (f.sinceReport === 0) { f.flaggedIdle = true; return `${f.id} 0 (idle ${Math.round((t - f.created) / 60)}m, remove?)`; }
          const s = `${f.id} ${f.caught} (+${f.sinceReport})`; f.sinceReport = 0; return s;
        }).join(' · '));
        this.lastFlush.filters = t;
      }
    }
  }

  /** Add or replace a filter (the error agent writes these). Default expiry 30 min of game time. */
  addFilter(f) {
    const t = this.now();
    const filter = { action: 'count', ...f, caught: 0, sinceReport: 0, created: t, until: f.until ?? (f.ttl === 0 ? null : t + (f.ttl ?? 1800)) };
    this.filters = this.filters.filter((x) => x.id !== filter.id);
    this.filters.push(filter);
    return filter;
  }
  removeFilter(id) { this.filters = this.filters.filter((f) => f.id !== id); }

  /** What the Signals tab and `/game/signals.json` show. */
  summary() {
    return {
      raw: this.raw, sent: { ...this.sent },
      groups: [...this.groups.values()].map((g) => ({ key: g.key, kind: g.kind, count: g.count, template: g.template, where: g.frames[0] ?? null })),
      filters: this.filters.map((f) => ({ id: f.id, action: f.action, caught: f.caught, match: f.match })),
      watches: [...this.watches.values()].map((w) => ({ id: w.id, on: w.on, value: w.prev })),
    };
  }
}
