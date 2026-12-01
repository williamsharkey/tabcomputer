// tabgame input (docs/GAMESTUDIO.md): named actions. Systems never read keys;
// they read actions (move, aim, act, alt, jump, dash...). The keyboard, a bot,
// a replay and a test all set actions the same way, so a recorded session plays
// back exactly and a bot can play any game.

/** Key names (KeyboardEvent.code) for the binding words game.json uses. */
const WORDS = {
  wasd: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] },
  arrows: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'] },
  space: ['Space'], shift: ['ShiftLeft', 'ShiftRight'], enter: ['Enter'], e: ['KeyE'], q: ['KeyQ'], f: ['KeyF'], r: ['KeyR'],
  z: ['KeyZ'], x: ['KeyX'], c: ['KeyC'], j: ['KeyJ'], k: ['KeyK'], mouse: ['Mouse0'], mouse2: ['Mouse2'],
};

/** game.json `inputs`: { move: "wasd|arrows", jump: "space", act: "e|mouse" } → codes per action */
export function parseBindings(inputs = {}) {
  const axes = {}, buttons = {};
  for (const [action, spec] of Object.entries(inputs)) {
    const words = String(spec).split('|').map((w) => w.trim().toLowerCase()).filter(Boolean);
    if (words.some((w) => WORDS[w] && !Array.isArray(WORDS[w]))) {
      const ax = { up: [], down: [], left: [], right: [] };
      for (const w of words) { const d = WORDS[w]; if (d && !Array.isArray(d)) for (const k of Object.keys(ax)) ax[k].push(...d[k]); }
      axes[action] = ax;
    } else {
      buttons[action] = words.flatMap((w) => (Array.isArray(WORDS[w]) ? WORDS[w] : w.length === 1 ? [`Key${w.toUpperCase()}`] : [w]));
    }
  }
  return { axes, buttons };
}

export class Input {
  constructor(inputs = {}) {
    this.bind(inputs);
    this.down = new Set();
    /** set by bots and replays: action → {x, y} or boolean */
    this.scripted = new Map();
    /** set by on-screen controls (controls.js): action → {x, y} or boolean, alongside the keys */
    this.virtual = new Map();
    this.prev = new Set();
    this.now = new Set();
    this.pointer = { x: 0, y: 0 };
    this.log = null;
  }
  bind(inputs) { this.bindings = parseBindings(inputs); this.inputs = inputs; }

  /** An axis action (move) as {x, y}, each -1..1; y up is forward. */
  axis(action) {
    const s = this.scripted.get(action);
    if (s && typeof s === 'object') return { x: s.x ?? 0, y: s.y ?? 0 };
    const v = this.virtual.get(action);
    if (v && typeof v === 'object' && (v.x || v.y)) return { x: v.x ?? 0, y: v.y ?? 0 };
    const ax = this.bindings.axes[action];
    if (!ax) return { x: 0, y: 0 };
    const on = (ks) => ks.some((k) => this.down.has(k));
    let x = (on(ax.right) ? 1 : 0) - (on(ax.left) ? 1 : 0);
    let y = (on(ax.up) ? 1 : 0) - (on(ax.down) ? 1 : 0);
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }
  /** A button action is held. */
  held(action) {
    const s = this.scripted.get(action);
    if (typeof s === 'boolean') return s;
    if (this.virtual.get(action) === true) return true;
    return (this.bindings.buttons[action] ?? []).some((k) => this.down.has(k));
  }
  /** A button action went down this step. */
  pressed(action) { return this.now.has(action) && !this.prev.has(action); }

  /** Called once per fixed step by the runtime, before systems. */
  step(frame) {
    this.prev = this.now;
    this.now = new Set();
    for (const a of Object.keys(this.bindings.buttons)) if (this.held(a)) this.now.add(a);
    for (const [a, v] of this.virtual) if (v === true) this.now.add(a);
    for (const [a, v] of this.scripted) if (v === true) this.now.add(a);
    if (this.log) {
      const rec = {};
      for (const a of new Set([...Object.keys(this.bindings.axes), ...[...this.scripted.keys(), ...this.virtual.keys()].filter((k) => typeof (this.scripted.get(k) ?? this.virtual.get(k)) === 'object')])) { const v = this.axis(a); if (v.x || v.y) rec[a] = [v.x, v.y]; }
      for (const a of this.now) rec[a] = 1;
      if (Object.keys(rec).length) this.log.push([frame, rec]);
    }
  }

  /** Scripted input (bots, tests, replays): set('move', {x:1,y:0}); set('jump', true) */
  set(action, value) { if (value === null || value === undefined || value === false) this.scripted.delete(action); else this.scripted.set(action, value); }
  clear() { this.scripted.clear(); }

  /** Keyboard and mouse on a DOM target (the browser). Returns a function that detaches. */
  attach(target) {
    const kd = (e) => { this.down.add(e.code); };
    const ku = (e) => { this.down.delete(e.code); };
    const md = (e) => { this.down.add(`Mouse${e.button}`); };
    const mu = (e) => { this.down.delete(`Mouse${e.button}`); };
    const mm = (e) => { this.pointer.x = e.clientX; this.pointer.y = e.clientY; };
    const blur = () => this.down.clear();
    target.addEventListener('keydown', kd); target.addEventListener('keyup', ku);
    target.addEventListener('mousedown', md); target.addEventListener('mouseup', mu); target.addEventListener('mousemove', mm);
    target.addEventListener('blur', blur);
    return () => {
      target.removeEventListener('keydown', kd); target.removeEventListener('keyup', ku);
      target.removeEventListener('mousedown', md); target.removeEventListener('mouseup', mu); target.removeEventListener('mousemove', mm);
      target.removeEventListener('blur', blur);
    };
  }
}

/** Replay a recorded input log ([[frame, {action: [x,y] | 1}], ...]): call each step before the systems. */
export function replayer(log) {
  const byFrame = new Map(log);
  return (input, frame) => {
    input.clear();
    const rec = byFrame.get(frame);
    if (rec) for (const [a, v] of Object.entries(rec)) input.set(a, Array.isArray(v) ? { x: v[0], y: v[1] } : true);
  };
}
