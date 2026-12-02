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
      // on a dark chip, so it reads on a pale sky as well as a dark cave
      this.el.setAttribute('style', 'position:absolute;left:8px;top:6px;max-width:calc(100% - 16px);box-sizing:border-box;padding:3px 10px;border-radius:8px;background:rgba(8,10,18,.55);font:600 15px/1.4 system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none;white-space:pre-wrap;word-spacing:2px;display:none');
      parent.appendChild(this.el);
      this.msgEl = doc.createElement('div');
      this.msgEl.className = 'tg-msg';
      // a message (WAVE 2, the end screen) on a dark card in the middle, so it reads over any scene
      this.msgEl.setAttribute('style', 'position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);width:max-content;max-width:calc(100% - 32px);box-sizing:border-box;padding:10px 22px;border-radius:14px;background:rgba(8,10,18,.6);text-align:center;font:700 clamp(18px,5.5vw,28px)/1.3 system-ui,sans-serif;color:#fff;text-shadow:0 2px 4px #000;pointer-events:none;white-space:pre-line;display:none');
      parent.appendChild(this.msgEl);
      this.flashEl = doc.createElement('div');
      this.flashEl.className = 'tg-flash';
      this.flashEl.setAttribute('style', 'position:absolute;inset:0;pointer-events:none;opacity:0');
      parent.appendChild(this.flashEl);
    }
  }
  set(name, value) { this.values[name] = value; }
  message(text, seconds = 2, now = 0) { this.messages.push({ text, until: now + seconds }); }
  draw(now = 0, fx = null) {
    this.messages = this.messages.filter((m) => m.until > now);
    if (!this.el) return;
    const f = fx?.flashing() ?? 0;
    if (f || this.flashEl.style.opacity !== '0') { this.flashEl.style.background = fx?.flashColor ?? '#fff'; this.flashEl.style.opacity = String(Math.round(f * 100) / 100); }
    const text = Object.entries(this.values).map(([k, v]) => `${k}: ${typeof v === 'number' ? Math.round(v * 10) / 10 : v}`).join('   ');
    if (this.el.textContent !== text) { this.el.textContent = text; this.el.style.display = text ? 'block' : 'none'; }
    const msg = this.messages.at(-1)?.text ?? '';
    if (this.msgEl.textContent !== msg) { this.msgEl.textContent = msg; this.msgEl.style.display = msg ? 'block' : 'none'; }
  }
  remove() { this.el?.remove(); this.msgEl?.remove(); this.flashEl?.remove(); }
}
