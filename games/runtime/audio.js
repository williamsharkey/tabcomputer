// tabgame audio (docs/GAMESTUDIO.md): sound effects are parameters (sfx.js),
// music is a step pattern (music.js) swapped in on the next bar. With a real
// AudioContext it plays; without one (Node, tests, a muted wall tile) it records
// what it would have played, which is what tests and agents check.

const NOTE = { c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11 };
/** "A4" → 440, "C#3" → 138.6; a number is a frequency already. */
export function freqOf(n) {
  if (typeof n === 'number') return n;
  const m = /^([a-g][#b]?)(-?\d)$/i.exec(String(n).trim());
  if (!m) return null;
  const semis = NOTE[m[1].toLowerCase()] + (Number(m[2]) + 1) * 12;
  return 440 * Math.pow(2, (semis - 69) / 12);
}

/** music.js tracks: "C3 . E3 . G3 ." → steps of [note|null]; drums use k s h (kick snare hat). */
export function parseSteps(s) {
  return String(s).trim().split(/\s+/).map((t) => (t === '.' || t === '-' ? null : t));
}

/** A score's checks, for `game check` and tests. Returns problems (strings). */
export function checkScore(score) {
  const out = [];
  if (!score || typeof score !== 'object') return ['music.js must export an object { bpm, steps, tracks }'];
  if (!(score.bpm >= 30 && score.bpm <= 300)) out.push(`bpm ${score.bpm} is not 30..300`);
  const steps = score.steps ?? 16;
  for (const [i, t] of (score.tracks ?? []).entries()) {
    const cells = parseSteps(t.notes ?? t.pattern ?? '');
    // a track that isn't whole bars is padded with rests when it plays (no problem: it still loops on the bar)
    for (const c of cells) if (c && t.inst !== 'drums' && freqOf(c) === null) out.push(`track ${i}: "${c}" is not a note like C3 or F#4`);
    for (const c of cells) if (c && t.inst === 'drums' && !/^[ksh]+$/.test(c)) out.push(`track ${i}: drum step "${c}" must be k, s, h or a mix like ks`);
  }
  return out;
}

export class Audio {
  constructor({ ctx = null, now = () => 0 } = {}) {
    this.ctx = ctx;
    this.now = now;
    this.sfx = {};
    this.score = null;
    this.pending = null;
    this.events = [];          // recorded plays: [t, kind, name]
    this.plays = {};           // name → count
    this.step = 0;
    this.nextStepT = null;
    this.master = ctx ? ctx.createGain() : null;
    if (this.master) { this.master.gain.value = 0.5; this.master.connect(ctx.destination); }
    this.muted = false;
  }

  setSfx(table) { this.sfx = table ?? {}; }

  /** Play through this AudioContext from now on (made on the first click: browsers require it). */
  setContext(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);
  }

  /** Play a sound effect by name (sfx.js). Unknown names are counted, so coverage reports find them. */
  play(name, { at = null, volume = 1 } = {}) {
    this.plays[name] = (this.plays[name] ?? 0) + 1;
    const t = this.now();
    this.events.push([Math.round(t * 1000) / 1000, 'sfx', name]);
    if (this.events.length > 2000) this.events.splice(0, 1000);
    const p = this.sfx[name];
    if (!p || !this.ctx || this.muted) return !!p;
    this.voice(p, this.ctx.currentTime, volume);
    return true;
  }

  /** One synthesized voice: { freq, slide (Hz over the sound), shape, attack, sustain, decay, volume, vibrato } */
  voice(p, when, volume = 1, dest = this.master) {
    const ctx = this.ctx;
    const f0 = freqOf(p.freq ?? 440) ?? 440;
    const a = p.attack ?? 0.005, s = p.sustain ?? 0.05, d = p.decay ?? 0.15;
    const gain = ctx.createGain();
    const v = (p.volume ?? 0.5) * volume;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(v, when + a);
    gain.gain.setValueAtTime(v, when + a + s);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + a + s + d);
    let src;
    if (p.shape === 'noise') {
      const len = Math.ceil((a + s + d) * ctx.sampleRate);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      src = ctx.createBufferSource(); src.buffer = buf;
      if (p.freq) { const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f0; src.connect(bp); bp.connect(gain); }
      else src.connect(gain);
    } else {
      src = ctx.createOscillator();
      src.type = { tri: 'triangle', saw: 'sawtooth', square: 'square', sine: 'sine' }[p.shape] ?? 'square';
      src.frequency.setValueAtTime(f0, when);
      if (p.slide) src.frequency.linearRampToValueAtTime(Math.max(20, f0 + p.slide), when + a + s + d);
      src.connect(gain);
    }
    gain.connect(dest);
    src.start(when);
    src.stop(when + a + s + d + 0.02);
  }

  /** A new score starts on the next bar line (or now, when nothing plays). */
  setMusic(score) {
    if (!score) { this.score = null; this.pending = null; return; }
    if (!this.score) { this.score = score; this.step = 0; this.nextStepT = null; return; }
    this.pending = score;
  }

  /** Schedule music steps up to `lookahead` seconds ahead of the clock. */
  tick(lookahead = 0.1) {
    const sc = this.score;
    if (!sc) return;
    const t = this.now();
    const steps = sc.steps ?? 16;
    const stepDur = 60 / sc.bpm / (steps / 4);
    if (this.nextStepT === null) this.nextStepT = t;
    while (this.nextStepT < t + lookahead) {
      if (this.pending && this.step % steps === 0) {
        this.events.push([Math.round(this.nextStepT * 1000) / 1000, 'swap', `bpm ${this.pending.bpm}`]);
        this.score = this.pending; this.pending = null;
        return this.tick(lookahead);
      }
      for (const tr of this.score.tracks ?? []) {
        const cells = parseSteps(tr.notes ?? tr.pattern ?? '');
        if (!cells.length) continue;
        const bars = Math.ceil(cells.length / steps) * steps, at = this.step % bars; // padded to whole bars with rests
        const c = at < cells.length ? cells[at] : null;
        if (!c) continue;
        this.events.push([Math.round(this.nextStepT * 1000) / 1000, 'note', `${tr.inst}:${c}`]);
        if (this.ctx && !this.muted) this.noteVoice(tr, c, this.ctx.currentTime + (this.nextStepT - t));
      }
      if (this.events.length > 4000) this.events.splice(0, 2000);
      this.step++;
      this.nextStepT += stepDur;
    }
  }

  noteVoice(tr, c, when) {
    if (tr.inst === 'drums') {
      for (const ch of c) {
        if (ch === 'k') this.voice({ freq: 120, slide: -80, shape: 'sine', decay: 0.18, volume: 0.9 * (tr.vol ?? 1) }, when);
        if (ch === 's') this.voice({ freq: 1800, shape: 'noise', decay: 0.12, volume: 0.4 * (tr.vol ?? 1) }, when);
        if (ch === 'h') this.voice({ freq: 8000, shape: 'noise', decay: 0.04, volume: 0.2 * (tr.vol ?? 1) }, when);
      }
      return;
    }
    const shape = { bass: 'saw', lead: 'square', pad: 'tri', bell: 'sine' }[tr.inst] ?? tr.shape ?? 'square';
    this.voice({ freq: freqOf(c), shape, attack: tr.inst === 'pad' ? 0.08 : 0.005, sustain: 0.05, decay: tr.inst === 'pad' ? 0.6 : 0.18, volume: 0.25 * (tr.vol ?? 1) }, when);
  }

  stats() { return { plays: { ...this.plays }, music: this.score ? { bpm: this.score.bpm, step: this.step } : null }; }
}
