// g.fx: game feel the runtime draws, so a game asks for it in one line (skills/tabgame "Feel").
//   g.fx.burst(e or [x, y, z], { color, n, speed, life, size })  sparks flying out, fading
//   g.fx.shake(strength = 0.3, seconds = 0.25)                   the camera shakes
//   g.fx.flash(color = '#fff', seconds = 0.15)                   the screen flashes
// Pure looks: they never change the game (their own random numbers, not g.random), and headless
// they only count (game test shows `fx: burst 12, shake 3`).
const MAX = 256;

export class Fx {
  constructor() {
    this.parts = [];          // { x, y, z, vx, vy, vz, age, life, size, color }
    this.counts = {};
    this.shakeAmp = 0; this.shakeLeft = 0; this.shakeLen = 0;
    this.flashColor = '#fff'; this.flashLeft = 0; this.flashLen = 0;
    this.seed = 12345;
  }
  rnd() { this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return this.seed / 0x7fffffff; }
  count(k) { this.counts[k] = (this.counts[k] ?? 0) + 1; }

  burst(at, { color = 6, n = 18, speed = 5, life = 0.55, size = 0.32 } = {}) {
    this.count('burst');
    const p = at?.pos ?? at;
    const [x, y, z] = Array.isArray(p) ? p : [p?.x ?? 0, p?.y ?? 0, p?.z ?? 0];
    for (let i = 0; i < Math.min(48, n); i++) {
      const a = this.rnd() * Math.PI * 2, up = 0.3 + this.rnd() * 0.9, s = speed * (0.5 + this.rnd() * 0.7);
      this.parts.push({ x, y: y + 0.5, z, vx: Math.cos(a) * s, vy: up * s, vz: Math.sin(a) * s, age: 0, life: life * (0.7 + this.rnd() * 0.6), size, color });
    }
    if (this.parts.length > MAX) this.parts.splice(0, this.parts.length - MAX);
  }
  shake(strength = 0.3, seconds = 0.25) { this.count('shake'); this.shakeAmp = Math.max(this.shakeAmp * (this.shakeLeft > 0 ? 1 : 0), Math.min(2, strength)); this.shakeLeft = this.shakeLen = seconds; }
  flash(color = '#fff', seconds = 0.15) { this.count('flash'); this.flashColor = color; this.flashLeft = this.flashLen = seconds; }

  step(dt) {
    for (const q of this.parts) { q.age += dt; q.vy -= 9 * dt; q.x += q.vx * dt; q.y = Math.max(0.05, q.y + q.vy * dt); q.z += q.vz * dt; }
    if (this.parts.length) this.parts = this.parts.filter((q) => q.age < q.life);
    if (this.shakeLeft > 0) this.shakeLeft = Math.max(0, this.shakeLeft - dt);
    if (this.flashLeft > 0) this.flashLeft = Math.max(0, this.flashLeft - dt);
  }
  /** the camera's offset now (render.js) */
  offset() {
    if (this.shakeLeft <= 0) return null;
    const k = this.shakeAmp * (this.shakeLeft / this.shakeLen);
    return [(this.rnd() - 0.5) * 2 * k, (this.rnd() - 0.5) * 2 * k, (this.rnd() - 0.5) * 2 * k];
  }
  /** the flash's opacity now (hud.js) */
  flashing() { return this.flashLeft > 0 ? 0.55 * (this.flashLeft / this.flashLen) : 0; }
  clear() { this.parts = []; this.shakeLeft = 0; this.flashLeft = 0; }
}
