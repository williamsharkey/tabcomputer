// tabgame controls (docs/GAMESTUDIO.md): every game's named actions, on any device,
// without the game doing anything. From game.json `inputs` (and optional `labels`):
//   - a card that says what the keys do, at the start (and on H or ?), gone at the first move
//   - on a touch screen: a stick per axis action (move on the left, a second one on the
//     right) and a big labelled button per button action, through Input.virtual
//   - when the game ends: a Play again button (R does the same on a keyboard)
// The host calls update() each frame (Stage does it for its tiles).

/** How a binding word reads to a player */
const WORD = { wasd: 'WASD', arrows: 'arrows', space: 'Space', shift: 'Shift', enter: 'Enter', mouse: 'click', mouse2: 'right-click' };
const say = (spec) => String(spec).split('|').map((w) => w.trim().toLowerCase()).filter(Boolean).map((w) => WORD[w] ?? w.toUpperCase()).join(' / ');
const title = (s) => String(s).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
const AXIS_WORDS = new Set(['wasd', 'arrows']);

/** [{ action, label, keys, axis }] from game.json inputs (labels: { action: 'Dig' }) */
export function describeControls(inputs = {}, labels = {}) {
  return Object.entries(inputs).map(([action, spec]) => ({
    action, label: labels[action] ?? title(action), keys: say(spec),
    axis: String(spec).split('|').some((w) => AXIS_WORDS.has(w.trim().toLowerCase())),
  }));
}

const css = (el, s) => { el.setAttribute('style', s); return el; };

export class Controls {
  /**
   * game: a Game; opts: { document, parent, touch: 'auto' | true | false, hint: true, restart: true }
   * 'auto' shows the touch layer on a coarse pointer or at the first touch.
   */
  constructor(game, { document: doc = globalThis.document, parent = null, touch = 'auto', hint = true, restart = true } = {}) {
    this.game = game; this.doc = doc; this.items = describeControls(game.manifest.inputs, game.manifest.labels);
    this.touchOn = false; this.hintUntil = 0; this.moved = false; this.disposers = [];
    if (!doc || !parent) return;
    this.root = css(doc.createElement('div'), 'position:absolute;inset:0;pointer-events:none;font:600 14px/1.3 system-ui,sans-serif;color:#fff;user-select:none;-webkit-user-select:none');
    this.root.className = 'tg-controls';
    parent.appendChild(this.root);
    if (hint && this.items.length) this.makeHint();
    if (restart) this.makeRestart();
    this.pad = css(doc.createElement('div'), 'position:absolute;inset:0;display:none;pointer-events:none;touch-action:none');
    this.pad.className = 'tg-touch';
    this.root.appendChild(this.pad);
    this.makeTouch();
    const coarse = (() => { try { return globalThis.matchMedia?.('(pointer: coarse)').matches; } catch { return false; } })();
    if (touch === true || (touch === 'auto' && coarse)) this.showTouch(true);
    if (touch === 'auto') this.listen(parent, 'touchstart', () => this.showTouch(true), { passive: true });
    // the game's own keys: H or ? shows the card again
    this.listen(doc, 'keydown', (e) => { if (e.target?.closest?.('input,textarea,[contenteditable]')) return; if (e.key === 'h' || e.key === 'H' || e.key === '?') this.showHint(); });
  }

  listen(t, ev, fn, o) { t.addEventListener(ev, fn, o); this.disposers.push(() => t.removeEventListener(ev, fn, o)); }

  // ── the card ──
  makeHint() {
    const d = this.doc;
    // in a corner, not over the scene: bottom left with a keyboard, under the HUD on a touch screen (the stick is bottom left)
    this.hint = css(d.createElement('div'), 'position:absolute;left:10px;bottom:12px;max-width:min(360px,62%);padding:9px 12px;font-size:13px;border-radius:12px;background:rgba(10,12,20,.72);text-shadow:none;transition:opacity .4s;pointer-events:none');
    this.hint.className = 'tg-hint';
    const goal = this.game.manifest.goal ? `<div style="font-weight:700;margin-bottom:6px">${esc(this.game.manifest.goal)}</div>` : '';
    const rows = this.items.map((i) => `<div><span style="display:inline-block;min-width:118px;padding-right:10px;opacity:.75">${esc(i.keys)}</span>${esc(i.label)}</div>`).join('');
    this.hint.innerHTML = `${goal}${rows}<div style="opacity:.55;font-weight:400;margin-top:6px;font-size:12px">H shows this again</div>`;
    this.root.appendChild(this.hint);
    this.showHint();
  }
  showHint(seconds = 7) { if (!this.hint) return; this.hint.style.opacity = '1'; this.hintUntil = this.game.t + seconds; this.moved = false; this.hintShownAt = this.game.t; }

  // ── Play again ──
  makeRestart() {
    this.again = css(this.doc.createElement('button'), 'position:absolute;left:50%;top:calc(40% + 84px);transform:translateX(-50%);display:none;pointer-events:auto;padding:12px 22px;border-radius:24px;border:0;background:#fff;color:#111;font:700 16px system-ui,sans-serif;cursor:pointer;touch-action:manipulation');
    this.again.className = 'tg-again';
    this.again.textContent = 'Play again';
    this.listen(this.again, 'click', () => this.game.restart());
    this.root.appendChild(this.again);
  }

  // ── touch ──
  makeTouch() {
    const axes = this.items.filter((i) => i.axis).slice(0, 2);
    const buttons = this.items.filter((i) => !i.axis);
    axes.forEach((a, k) => this.stick(a.action, k === 0 ? 'left' : 'right', buttons.length && k === 1));
    buttons.slice(0, 4).forEach((b, k) => this.button(b, k, axes.length > 1));
  }
  stick(action, side, raised) {
    const d = this.doc, R = 56;
    const base = css(d.createElement('div'), `position:absolute;${side}:22px;bottom:${raised ? 170 : 26}px;width:${R * 2}px;height:${R * 2}px;border-radius:50%;background:rgba(10,12,20,.28);border:2px solid rgba(255,255,255,.6);box-shadow:0 0 0 1px rgba(0,0,0,.25);pointer-events:auto;touch-action:none`);
    base.className = `tg-stick tg-stick-${action}`;
    const knob = css(d.createElement('div'), `position:absolute;left:${R - 24}px;top:${R - 24}px;width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.75);box-shadow:0 1px 3px rgba(0,0,0,.4)`);
    base.appendChild(knob);
    this.pad.appendChild(base);
    let id = null;
    const move = (e) => {
      const r = base.getBoundingClientRect?.() ?? { left: 0, top: 0, width: R * 2, height: R * 2 };
      let x = (e.clientX - r.left - r.width / 2) / R, y = (e.clientY - r.top - r.height / 2) / R;
      const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      knob.style.left = `${R - 24 + x * R * 0.6}px`; knob.style.top = `${R - 24 + y * R * 0.6}px`;
      // a small dead zone; y up on screen is forward
      this.game.input.virtual.set(action, Math.hypot(x, y) < 0.18 ? { x: 0, y: 0 } : { x, y: -y });
      this.moved = true;
    };
    const end = () => { id = null; this.game.input.virtual.delete(action); knob.style.left = `${R - 24}px`; knob.style.top = `${R - 24}px`; };
    this.listen(base, 'pointerdown', (e) => { id = e.pointerId; base.setPointerCapture?.(e.pointerId); move(e); e.preventDefault?.(); });
    this.listen(base, 'pointermove', (e) => { if (id !== null && e.pointerId === id) move(e); });
    this.listen(base, 'pointerup', end); this.listen(base, 'pointercancel', end);
  }
  button(item, k, twoSticks) {
    const d = this.doc, size = k === 0 ? 76 : 60;
    // the first (main) button biggest, bottom right; the others in an arc above and left of it
    const spots = twoSticks ? [[22, 26], [22, 112], [104, 26], [104, 112]] : [[26, 30], [112, 22], [24, 118], [104, 104]];
    const [right, bottom] = spots[k];
    const b = css(d.createElement('div'), `position:absolute;right:${right}px;bottom:${bottom}px;width:${size}px;height:${size}px;border-radius:50%;background:rgba(10,12,20,.38);border:2px solid rgba(255,255,255,.7);box-shadow:0 0 0 1px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;text-align:center;font-size:${size > 70 ? 14 : 12}px;pointer-events:auto;touch-action:none;text-shadow:0 1px 2px #000`);
    b.className = `tg-btn tg-btn-${item.action}`;
    b.textContent = item.label;
    this.pad.appendChild(b);
    const on = (v) => { if (v) this.game.input.virtual.set(item.action, true); else this.game.input.virtual.delete(item.action); b.style.background = v ? 'rgba(255,255,255,.55)' : 'rgba(10,12,20,.38)'; if (v) this.moved = true; };
    this.listen(b, 'pointerdown', (e) => { b.setPointerCapture?.(e.pointerId); on(true); e.preventDefault?.(); });
    this.listen(b, 'pointerup', () => on(false)); this.listen(b, 'pointercancel', () => on(false));
  }
  showTouch(on) {
    if (!this.pad || this.touchOn === on) return;
    this.touchOn = on; this.pad.style.display = on ? 'block' : 'none';
    // the end screen says "press R" only with a keyboard: on a touch screen the Play again button says it
    this.game.touch = on;
    if (this.hint) Object.assign(this.hint.style, on ? { top: '44px', bottom: 'auto', maxWidth: 'min(360px,86%)' } : { top: 'auto', bottom: '12px', maxWidth: 'min(360px,62%)' });
    // the card speaks of the sticks and buttons, not keys
    if (on && this.hint) for (const s of this.hint.querySelectorAll('span')) s.style.display = 'none';
  }

  /** Each frame: the card fades after the first move (and a moment to read it), Play again shows when the game ends. */
  update() {
    if (!this.root) return;
    const g = this.game;
    if (this.hint && this.hint.style.opacity === '1') {
      const input = g.input.down.size > 0 || this.moved;
      if (input) this.moved = true;
      if (g.t > this.hintUntil || (this.moved && g.t - this.hintShownAt > 1.5)) this.hint.style.opacity = '0';
    }
    if (this.again) { const show = g.over ? 'block' : 'none'; if (this.again.style.display !== show) this.again.style.display = show; }
  }

  dispose() { for (const f of this.disposers.splice(0)) f(); this.root?.remove(); this.game.input.virtual.clear(); }
}

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`); }
