// tabgame HUD: named values and short messages over the canvas, as DOM text
// (so tests read it with linkedom and agents read it as text).
export class Hud {
  constructor(doc = null, parent = null) {
    this.values = {};
    this.messages = [];
    this.el = null;
    if (doc && parent) {
      this.el = doc.createElement('div');
      this.el.className = 'tg-hud';
      this.el.setAttribute('style', 'position:absolute;left:10px;right:10px;top:8px;font:600 15px/1.4 system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none;white-space:pre-wrap;word-spacing:2px');
      parent.appendChild(this.el);
      this.msgEl = doc.createElement('div');
      this.msgEl.className = 'tg-msg';
      this.msgEl.setAttribute('style', 'position:absolute;left:0;right:0;top:40%;text-align:center;font:700 28px system-ui,sans-serif;color:#fff;text-shadow:0 2px 4px #000;pointer-events:none;white-space:pre-line');
      parent.appendChild(this.msgEl);
    }
  }
  set(name, value) { this.values[name] = value; }
  message(text, seconds = 2, now = 0) { this.messages.push({ text, until: now + seconds }); }
  draw(now = 0) {
    this.messages = this.messages.filter((m) => m.until > now);
    if (!this.el) return;
    const text = Object.entries(this.values).map(([k, v]) => `${k}: ${typeof v === 'number' ? Math.round(v * 10) / 10 : v}`).join('   ');
    if (this.el.textContent !== text) this.el.textContent = text;
    const msg = this.messages.at(-1)?.text ?? '';
    if (this.msgEl.textContent !== msg) this.msgEl.textContent = msg;
  }
  remove() { this.el?.remove(); this.msgEl?.remove(); }
}
