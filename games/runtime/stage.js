// tabgame stage (docs/GAMESTUDIO.md): one WebGL renderer drawing one game or a grid
// of them (the wall, tile mode), each in its own viewport. Browsers cap WebGL
// contexts per page (about 16), so tiles share one. The tile under the pointer
// gets the keyboard and runs every frame; the others run at `idleHz`.
import * as THREE from 'three';
import { View } from './render.js';

/**
 * Columns for `n` spots in a w × h area: the grid whose cells are closest to square, so a wide
 * monitor gets more columns and fewer rows and a phone held upright the other way round
 * (empty spots in the last row count against a grid, a little).
 */
export function gridCols(n, w, h) {
  if (n <= 1 || !(w > 0 && h > 0)) return Math.max(1, Math.ceil(Math.sqrt(n)));
  let best = 1, score = Infinity;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const s = Math.abs(Math.log((w / c) / (h / r))) + 0.35 * ((c * r - n) / n);
    if (s < score - 1e-9) { score = s; best = c; }
  }
  return best;
}

export class Stage {
  constructor(canvas, { idleHz = 15, onFrame = null } = {}) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio ?? 1));
    this.tiles = [];          // { game, view, rect, hud, last, slot }
    this.slots = 0;           // spots reserved ahead of loading (no re-layout as games arrive)
    this.cols = null;         // a fixed number of columns (Game Feed's grid), else the squarest for the count
    this.rects = [];          // every spot's rect, filled or not
    this.active = 0;
    this.idleHz = idleHz;
    this.onFrame = onFrame;
    this.running = false;
    this.frameMs = [];
  }

  /** A View on the shared renderer, for a Game's opts.view. */
  makeView() { return new View({ renderer: this.renderer }); }

  /**
   * Reserve `n` spots: the grid is laid out for all of them now, and games added
   * later (with `{ slot }`) take theirs without moving anything else.
   */
  reserve(n) { this.slots = n; this.layout(); }
  add(game, extra = {}) {
    const t = { game, view: game.view, rect: null, last: 0, ...extra };
    this.tiles.push(t);
    if (this.tiles.length > this.slots || t.slot == null) this.layout(); else t.rect = this.rects[t.slot];
    return t;
  }
  remove(game) { this.tiles = this.tiles.filter((t) => t.game !== game); this.layout(); }
  clear() { this.tiles = []; this.slots = 0; }

  /** Lay the tiles out in a grid (cols × rows) over the canvas, in CSS pixels. */
  layout(cols = null) {
    const n = Math.max(this.tiles.length, this.slots) || 1;
    const w = this.canvas.clientWidth || this.canvas.width, h = this.canvas.clientHeight || this.canvas.height;
    const c = cols ?? this.cols ?? gridCols(n, w, h);
    const r = Math.ceil(n / c);
    const tw = w / c, th = h / r;
    this.rects = Array.from({ length: n }, (_, i) => ({ x: (i % c) * tw, y: Math.floor(i / c) * th, w: tw, h: th }));
    this.tiles.forEach((t, i) => { t.rect = this.rects[t.slot ?? i]; });
    // resizing the drawing buffer clears it: only when the size really changed
    if (w !== this.sizeW || h !== this.sizeH) { this.sizeW = w; this.sizeH = h; this.renderer.setSize(w, h, false); }
    return { cols: c, rows: r };
  }

  /** The tile at a point (CSS pixels in the canvas). */
  tileAt(x, y) { return this.tiles.findIndex((t) => t.rect && x >= t.rect.x && x < t.rect.x + t.rect.w && y >= t.rect.y && y < t.rect.y + t.rect.h); }

  start() {
    if (this.running) return;
    this.running = true;
    let prev = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const t0 = performance.now();
      this.frame(dt, now);
      this.frameMs.push(performance.now() - t0);
      if (this.frameMs.length > 120) this.frameMs.shift();
      this.onFrame?.(this);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  stop() { this.running = false; }

  frame(dt, now = performance.now()) {
    const H = this.canvas.clientHeight || this.canvas.height;
    this.renderer.setScissorTest(true);
    const idleEvery = 1000 / this.idleHz;
    for (const [i, t] of this.tiles.entries()) {
      const focused = i === this.active || this.tiles.length === 1;
      // idle tiles update at idleHz, but every tile is drawn every frame: the browser
      // clears a WebGL canvas between frames, so a tile not drawn would go black
      if (focused || now - t.last >= idleEvery) {
        const step = focused ? dt : Math.min(0.25, (now - t.last) / 1000);
        t.last = now;
        t.game.opts.noDraw = true;
        t.game.tick(step);
      }
      t.game.controls?.update();
      const { x, y, w, h } = t.rect;
      t.view.render({ x, y: H - y - h, w, h });
    }
    this.renderer.setScissorTest(false);
  }

  /** Median frame time (ms) over the last two seconds. */
  frameTime() { const s = [...this.frameMs].sort((a, b) => a - b); return s.length ? Math.round(s[Math.floor(s.length / 2)] * 100) / 100 : 0; }

  /** A PNG of one tile (an agent's screenshot): the next frame drawn, read back. */
  async shot(i = this.active, type = 'image/png') {
    const t = this.tiles[i];
    if (!t) return null;
    const { w, h } = t.rect;
    const off = document.createElement('canvas');
    off.width = Math.round(w); off.height = Math.round(h);
    this.renderer.setScissorTest(false);
    const H = this.canvas.clientHeight || this.canvas.height;
    t.view.render({ x: t.rect.x, y: H - t.rect.y - h, w, h });
    const dpr = this.renderer.getPixelRatio();
    off.getContext('2d').drawImage(this.canvas, t.rect.x * dpr, t.rect.y * dpr, w * dpr, h * dpr, 0, 0, off.width, off.height);
    return new Promise((res) => off.toBlob(res, type));
  }
}
