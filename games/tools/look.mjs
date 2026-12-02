#!/usr/bin/env node
// A game folder in a real browser, as a person gets it: desktop and phone screenshots and
// the checks a person would notice (skills/eval/scenarios.mjs grades with it).
//   node games/tools/look.mjs DIR [--out SHOTS_DIR] [--json]
// Desktop 1280x720: it draws (not blank), the controls card shows the goal, the move keys move
// the player, no page errors. Phone 390x844 (touch): the sticks and buttons show, a drag on the
// move stick moves the player, the main button presses its action, nothing scrolls, the HUD
// text doesn't sit under the controls. Exit 0 when every check passes.
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, cpSync, writeFileSync, readFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname).replace(/\/$/, '');
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const out = opt('out');
const json = args.includes('--json');
const dir = resolve(args.filter((a) => !a.startsWith('--'))[0] ?? '.');

export async function look(gameDir, { shots = null } = {}) {
  const { loadPlaywright, chromiumPath } = await import(join(ROOT, 'tests/browser/_browser.mjs'));
  const { chromium } = loadPlaywright();
  const site = mkdtempSync(join(tmpdir(), 'tg-look-'));
  cpSync(gameDir, join(site, 'game'), { recursive: true, filter: (p) => !/\/\.(git|claude)(\/|$)/.test(p) });
  cpSync(join(ROOT, 'games/runtime'), join(site, 'tabgame'), { recursive: true });
  cpSync(join(ROOT, 'node_modules/three/build/three.module.js'), join(site, 'three.module.js'));
  writeFileSync(join(site, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>html,body{margin:0;height:100%;background:#111;overflow:hidden;touch-action:none;overscroll-behavior:none}canvas{width:100%;height:100%;display:block}#hud{position:fixed;inset:0;pointer-events:none}</style>
<script type="importmap">{"imports":{"three":"./three.module.js"}}</script></head><body><canvas id="c"></canvas><div id="hud"></div>
<script type="module">
import { loadGame, Controls } from './tabgame/index.js';
import { Stage } from './tabgame/stage.js';
const stage = new Stage(document.getElementById('c'));
const base = new URL('./game/', location.href);
const io = { read: async (rel) => { const r = await fetch(new URL(rel, base)); if (!r.ok) throw new Error(rel); return r.text(); }, load: (rel, v) => import(new URL(rel + '?v=' + v, base).href) };
try {
  const { game } = await loadGame(io, { view: stage.makeView(), document, hudParent: document.getElementById('hud') });
  game.input.attach(window);
  game.controls = new Controls(game, { document, parent: document.getElementById('hud') });
  stage.add(game); addEventListener('resize', () => stage.layout()); stage.start();
  window.__game = game; window.__stage = stage;
} catch (e) { window.__loadError = String(e?.stack || e); }
</script></body></html>`);
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
  const server = createServer((q, r) => {
    let p = join(site, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (p.endsWith('/')) p = join(p, 'index.html');
    if (!p.startsWith(site) || !existsSync(p) || statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); r.end(readFileSync(p));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const mac = process.platform === 'darwin' && existsSync('/Applications/Google Chrome.app');
  const browser = await chromium.launch({ executablePath: mac ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : chromiumPath('/opt/pw-browsers/chromium'), headless: true, args: mac ? ['--use-angle=metal'] : ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const checks = [];
  const check = (ok, name, detail = '') => checks.push({ ok: !!ok, name, ...(ok ? {} : { detail: String(detail).slice(0, 240) }) });
  const pixels = (page) => page.evaluate(async () => {
    const blob = await window.__stage.shot(0);
    const img = await createImageBitmap(blob);
    const c = new OffscreenCanvas(64, 36); const x = c.getContext('2d'); x.drawImage(img, 0, 0, 64, 36);
    const d = x.getImageData(0, 0, 64, 36).data; const seen = new Set(); let lum = 0;
    const count = new Map();
    for (let i = 0; i < d.length; i += 4) { const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4); seen.add(k); count.set(k, (count.get(k) ?? 0) + 1); lum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; }
    // flat: the share of the picture in its most common colour (a wall filling the view is nearly all of it)
    return { colors: seen.size, lum: Math.round(lum / (d.length / 4)), flat: Math.round(100 * Math.max(...count.values()) / (d.length / 4)) };
  });
  // where the player is, which way it faces, and its own data (a turret's angle, a beam's reach)
  const playerAt = (page) => page.evaluate(() => { const p = window.__game?.player; return p ? { pos: p.pos.toArray(), rot: p.rot.y, data: JSON.stringify(p.data) } : null; });
  const moved = (a, b) => a && b && (Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]) > 0.3 || Math.abs(a.rot - b.rot) > 0.1 || a.data !== b.data);
  try {
    // ── desktop ──
    const desk = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    const errs = [];
    desk.on('pageerror', (e) => errs.push(e.message)); desk.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    await desk.goto(url);
    await desk.waitForFunction(() => window.__game || window.__loadError, null, { timeout: 30_000 });
    const loadError = await desk.evaluate(() => window.__loadError);
    check(!loadError, 'loads in the browser', loadError);
    if (!loadError) {
      await desk.waitForTimeout(1200);
      const hint = await desk.evaluate(() => { const h = document.querySelector('.tg-hint'); return h ? { text: h.textContent, shown: h.style.opacity === '1' } : null; });
      check(hint?.shown, 'the controls card shows at the start', JSON.stringify(hint));
      if (shots) await desk.screenshot({ path: join(shots, 'desktop-start.png') });
      const px = await pixels(desk);
      check(px.colors >= 10 && px.lum > 12, 'the game draws a picture (not blank or near-black)', JSON.stringify(px));
      const m = JSON.parse(readFileSync(join(gameDir, 'game.json'), 'utf8'));
      const axis = Object.entries(m.inputs ?? {}).find(([, v]) => /wasd|arrows/.test(v));
      if (axis && !m.combined?.noPlayerMove) {
        // whichever way the player can go: try right, then up, left, down
        let ok = false; const tries = [['KeyD', 'ArrowRight'], ['KeyW', 'ArrowUp'], ['KeyA', 'ArrowLeft'], ['KeyS', 'ArrowDown']];
        for (const [i, keys] of tries.entries()) {
          const a = await playerAt(desk); const key = /wasd/.test(axis[1]) ? keys[0] : keys[1];
          await desk.keyboard.down(key); await desk.waitForTimeout(700); await desk.keyboard.up(key);
          if (moved(a, await playerAt(desk))) {
            ok = true;
            // first person: that key turned the view (often to face a wall): turn back the way a player would
            if (m.camera?.rig === 'fps' && i % 2 === 0) { const back = tries[i + 2][/wasd/.test(axis[1]) ? 0 : 1]; await desk.keyboard.down(back); await desk.waitForTimeout(700); await desk.keyboard.up(back); }
            break;
          }
        }
        check(ok, `the ${axis[0]} keys move or turn the player`, 'no key changed it');
      }
      await desk.waitForTimeout(2500);
      if (shots) await desk.screenshot({ path: join(shots, 'desktop-play.png') });
      const hud = await desk.evaluate(() => document.querySelector('.tg-hud')?.textContent ?? '');
      check(hud.trim().length > 0, 'the HUD shows something', 'empty HUD');
    }
    check(!errs.length, 'no page errors on the desktop', errs.slice(0, 3).join(' | '));
    await desk.context().close();

    // ── phone ──
    if (!loadError) {
      const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })).newPage();
      const perrs = [];
      phone.on('pageerror', (e) => perrs.push(e.message));
      await phone.goto(url);
      await phone.waitForFunction(() => window.__game || window.__loadError, null, { timeout: 30_000 });
      await phone.waitForTimeout(1200);
      const layer = await phone.evaluate(() => {
        const r = (el) => { const b = el.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
        const ctrls = [...document.querySelectorAll('.tg-stick, .tg-btn')].map((e) => ({ cls: e.className, r: r(e) }));
        const hud = document.querySelector('.tg-hud'); const msg = document.querySelector('.tg-msg');
        return { shown: document.querySelector('.tg-touch')?.style.display === 'block', ctrls, hud: hud && hud.textContent.trim() ? r(hud) : null, scroll: [document.scrollingElement.scrollWidth, document.scrollingElement.scrollHeight, innerWidth, innerHeight] };
      });
      const actions = JSON.parse(readFileSync(join(gameDir, 'game.json'), 'utf8')).inputs ?? {};
      check(!Object.keys(actions).length || (layer.shown && layer.ctrls.length), 'the phone shows touch controls', JSON.stringify(layer).slice(0, 200));
      check(layer.scroll[0] <= layer.scroll[2] + 1 && layer.scroll[1] <= layer.scroll[3] + 1, 'nothing scrolls on the phone', JSON.stringify(layer.scroll));
      const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
      const under = layer.hud ? layer.ctrls.filter((c) => overlap(c.r, layer.hud)) : [];
      check(!under.length, 'the HUD text is clear of the touch controls', JSON.stringify(under));
      const cdp = await phone.context().newCDPSession(phone);
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      const stick = layer.ctrls.find((c) => /tg-stick/.test(c.cls));
      if (stick) {
        const cx = (stick.r[0] + stick.r[2]) / 2, cy = (stick.r[1] + stick.r[3]) / 2;
        let ok = false;
        for (const [dx, dy] of [[40, 0], [0, -40], [-40, 0], [0, 40]]) {
          const a = await playerAt(phone);
          await touch('touchStart', [[cx, cy]]); await touch('touchMove', [[cx + dx / 2, cy + dy / 2]]); await touch('touchMove', [[cx + dx, cy + dy]]);
          await phone.waitForTimeout(700); await touch('touchEnd', []);
          if (moved(a, await playerAt(phone))) { ok = true; break; }
        }
        check(ok, 'dragging the stick moves or turns the player', 'no drag changed it');
      }
      const btn = layer.ctrls.find((c) => /tg-btn/.test(c.cls));
      if (btn) {
        const action = btn.cls.split('tg-btn-')[1];
        const bx = (btn.r[0] + btn.r[2]) / 2, by = (btn.r[1] + btn.r[3]) / 2;
        await touch('touchStart', [[bx, by]]);
        const held = await phone.evaluate((a) => window.__game.input.held(a), action);
        await phone.waitForTimeout(150); await touch('touchEnd', []);
        check(held, `the ${action} button presses ${action}`);
      }
      await phone.waitForTimeout(1500);
      if (shots) await phone.screenshot({ path: join(shots, 'phone.png') });
      check(!perrs.length, 'no page errors on the phone', perrs.slice(0, 3).join(' | '));
      await phone.context().close();
    }
  } finally {
    await browser.close(); server.close(); rmSync(site, { recursive: true, force: true });
  }
  return { ok: checks.every((c) => c.ok), checks };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(decodeURIComponent(new URL(import.meta.url).pathname))) {
  if (out) mkdirSync(out, { recursive: true });
  const r = await look(dir, { shots: out ?? null });
  if (json) console.log(JSON.stringify(r));
  else { for (const c of r.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.detail ? `: ${c.detail}` : ''}`); console.log(r.ok ? 'all checks passed' : `${r.checks.filter((c) => !c.ok).length} failed`); }
  process.exit(r.ok ? 0 : 1);
}
