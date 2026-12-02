// Game Studio (docs/GAMESTUDIO.md) in Chromium: the wall, Go, live edits, shots,
// Refresh Scene, tiles and the agents' overlay. Needs a build and a server:
//   npm run build && PORT=5311 STATIC_DIR=$PWD/dist node server.mjs &
//   node tests/browser/gamestudio.mjs [http://localhost:5311/] [--shots DIR]
// Prints the times and the wall's frame time and memory. Exits 1 if a check fails.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromiumPath, loadPlaywright } from './_browser.mjs';
const { chromium } = loadPlaywright();
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const shots = opt('--shots');
const base = args[0] || 'http://localhost:5311/';
if (shots) mkdirSync(shots, { recursive: true });
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `: ${detail}` : ''}`); if (!ok) failures++; };
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };

const browser = await chromium.launch({ executablePath: chromiumPath('/opt/pw-browsers/chromium'), args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const missing = []; // requests the server answered 404: the wall must not ask for files a preset doesn't have
page.on('response', (r) => { if (r.status() === 404) missing.push(r.url()); });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.text().slice(0, 300)); });
const sh = (cmd) => page.evaluate(async (cmd) => {
  let out = '';
  const s = Object.assign(window.__tabcomputer.shell.fork(), { terminal: null });
  s.cwd = '/home/user';
  const code = await s.execute(cmd, (x) => { out += x; }, (x) => { out += x; });
  return { out: out.replace(/\r\n/g, '\n').trim(), code };
}, cmd);
const studio = (fn) => page.evaluate(fn);

try {
  // tabcomputer.com's profile (gamestudio): the studio opens by itself, maximized, with no welcome card
  await page.goto(new URL('/?profile=gamestudio', base).toString());
  await page.waitForFunction(() => window.__tabcomputer?.terminal && !document.querySelector('.sd-booting'), null, { timeout: 90_000 });
  await page.waitForFunction(() => document.querySelector('.sd-gamestudio'), null, { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const front = await page.evaluate(() => ({
    studio: !!document.querySelector('.sd-gamestudio'),
    full: !!document.querySelector('.sd-win.gs-full .sd-gamestudio'),
    covers: (() => { const r = document.querySelector('.sd-win.gs-full')?.getBoundingClientRect(); return !!r && r.left === 0 && r.top === 0 && r.width === innerWidth && r.height === innerHeight; })(),
    welcome: !!document.querySelector('.sd-welcome'),
  }));
  check(front.studio && front.full && front.covers && !front.welcome, 'tabcomputer.com (the gamestudio profile) opens the Game Studio full screen, with no welcome card', JSON.stringify(front));
  await shot(page, 'front');
  // the rest on the desktop profile (os.tabcomputer.com's)
  await page.goto(new URL('/?profile=tabcomputer', base).toString());
  await page.waitForFunction(() => window.__tabcomputer?.terminal && !document.querySelector('.sd-booting'), null, { timeout: 90_000 });
  const plain = await page.evaluate(() => !!document.querySelector('.sd-gamestudio'));
  check(!plain, 'the desktop profile (os.tabcomputer.com) does not open it by itself');

  // the welcome card would sit over the studio
  await page.evaluate(() => { const kill = () => document.querySelector('.sd-welcome')?.remove(); kill(); setInterval(kill, 200); });
  // the wall; meanwhile: does a game's spot ever move once it's shown (re-layout jank), and how long are the frames
  await page.evaluate(() => {
    const seen = new Map(); const j = (window.__jank = { moves: 0, frames: [], placeholders: 0 });
    let prev = performance.now();
    const tick = (now) => {
      j.frames.push(now - prev); prev = now;
      for (const d of document.querySelectorAll('.sd-gamestudio .gs-huds > div')) {
        const name = d.textContent.split('\n')[0].replace(/ …$|  ✓.*$/, '').trim(); if (!name) continue;
        if (d.style.opacity === '.45' || d.style.opacity === '0.45') { j.placeholders++; }
        const at = `${d.style.left},${d.style.top}`;
        if (seen.has(name) && seen.get(name) !== at) j.moves++;
        seen.set(name, at);
      }
      if (!j.done) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const t0 = Date.now();
  await sh('game');
  await page.waitForFunction(() => /games, one WebGL context/.test(document.querySelector('.sd-gamestudio .gs-badge')?.textContent ?? ''), null, { timeout: 60_000 });
  console.log(`wall up in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const jank = await page.evaluate(() => { const j = window.__jank; j.done = true; const f = j.frames.slice(5); return { moves: j.moves, placeholders: j.placeholders, long: f.filter((x) => x > 50).length, worst: Math.round(Math.max(...f)), frames: f.length }; });
  console.log(`wall load: ${jank.frames} frames, ${jank.long} over 50 ms, worst ${jank.worst} ms; spots that moved: ${jank.moves}`);
  check(jank.moves === 0, 'no game moves once it is on the wall: every spot is reserved before loading', JSON.stringify(jank));
  check(jank.placeholders > 0, 'spots still loading show their game\'s name');
  await page.waitForTimeout(3000);
  const wall = await studio(() => ({
    tiles: document.querySelectorAll('.sd-gamestudio .gs-huds > div').length,
    badge: document.querySelector('.sd-gamestudio .gs-badge').textContent,
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
  }));
  check(!missing.some((u) => u.includes('/games/')), 'the wall asks only for files the presets have (no 404s)', missing.slice(0, 3).join(' '));
  check(wall.tiles >= 20, `the wall shows ${wall.tiles} live presets`, wall.badge);
  console.log(`wall JS heap ${wall.heapMB} MB`);
  await shot(page, 'wall');

  // pick the first two, Go
  const box = await page.locator('.sd-gamestudio .gs-canvas').boundingBox();
  await page.mouse.move(box.x + 30, box.y + 30); await page.mouse.click(box.x + 30, box.y + 30);
  await page.mouse.move(box.x + box.width * 0.4, box.y + 30); await page.mouse.click(box.x + box.width * 0.4, box.y + 30);
  // hovering the empty box shows ten example prompts above it; picking one fills the box
  await page.locator('.sd-gamestudio .gs-prompt').hover();
  const sug = await page.evaluate(() => {
    const m = document.querySelector('.sd-gamestudio .gs-suggest'), box = document.querySelector('.sd-gamestudio .gs-prompt');
    const items = [...m.querySelectorAll('.gs-suggest-item')];
    return { shown: getComputedStyle(m).display !== 'none', n: items.length, last: items.at(-1)?.textContent ?? '', above: m.getBoundingClientRect().bottom <= box.getBoundingClientRect().top + 1 };
  });
  check(sug.shown && sug.n === 10 && sug.above && /^mole daddy/.test(sug.last), 'hovering the empty prompt shows 10 examples above it, the mole game nearest', JSON.stringify(sug));
  await page.locator('.sd-gamestudio .gs-suggest-item').first().click();
  const picked = await page.evaluate(() => ({ v: document.querySelector('.sd-gamestudio .gs-prompt').value, open: getComputedStyle(document.querySelector('.sd-gamestudio .gs-suggest')).display !== 'none' }));
  check(picked.v.length > 10 && !picked.open, 'picking an example fills the box and closes the menu', JSON.stringify(picked));
  await page.locator('.sd-gamestudio .gs-prompt').fill('an underground miner who digs for gems');
  await page.locator('.sd-gamestudio [data-act=go]').click();
  await page.waitForFunction(() => document.querySelector('.sd-gamestudio')?.dataset.startMs || /could not start/.test(document.querySelector('.sd-gamestudio .gs-badge')?.textContent ?? ''), null, { timeout: 30_000 })
    .catch(async () => { throw new Error(`no start; the studio says: ${await studio(() => document.querySelector('.sd-gamestudio .gs-badge')?.textContent + ' | ' + document.querySelector('.sd-gamestudio .gs-picks')?.textContent)}`); });
  const started = await studio(() => document.querySelector('.sd-gamestudio .gs-badge').textContent);
  if (/could not start/.test(started)) throw new Error(started);
  const goMs = await studio(() => Number(document.querySelector('.sd-gamestudio').dataset.startMs));
  console.log(`Go to playing (copy/combine, install skills, load, first frame): ${goMs} ms`);
  check(goMs < 3000, 'Go starts the game within 3 s', `${goMs} ms`);
  await page.waitForTimeout(1500);
  await shot(page, 'play');

  // a live edit: the state survives, the edit lands as a system swap
  const dir = (await sh('ls -d ~/games/*/ | head -1')).out.replace(/\/$/, '');
  check(/underground-miner-digs/.test(dir), 'the folder is named from the prompt\'s words', dir);
  check(/underground miner/.test((await sh(`cat ${dir}/PROMPT.md`)).out), 'the prompt is saved as PROMPT.md');
  // Go with a prompt opens the agents beside the game: the game keeps its own column
  const cols = await studio(() => ({ game: document.querySelector('.sd-gamestudio .gs-game').getBoundingClientRect().width, agents: document.querySelector('.sd-gamestudio .gs-overlay').getBoundingClientRect().width }));
  check(cols.agents > 250 && cols.game > cols.agents * 0.9, 'the agents open beside the game, not over it', JSON.stringify(cols));
  // the prompt is the master agent's message: queued until Claude is at its input (here: never signed in), or sent
  const ag = await studio(() => document.querySelector('.sd-gamestudio').__studio.agents());
  check(ag.some((a) => a.role === 'master' && (a.asked || a.queued.some((q) => /underground miner/.test(q)))), "Go's prompt is the master agent's first message (queued or sent)", JSON.stringify(ag));
  await page.locator('.sd-gamestudio [data-act=agents]').first().click(); // hide them for the next checks
  const st1 = JSON.parse((await sh('game state')).out);
  const sys = JSON.parse((await sh(`cat ${dir}/game.json`)).out).systems.find((s) => s.includes('/move/'));
  await sh(`sed -i 's/g.tune.speed/(g.tune.speed * 1.5)/' ${dir}/${sys}`);
  await page.waitForTimeout(600);
  const edits = (await sh('game edits')).out;
  check(new RegExp(`${sys.replace(/[./]/g, '\\$&')}: system`).test(edits), 'saving a system swaps it into the running game', edits);
  const st2 = JSON.parse((await sh('game state')).out);
  check(st2.t > st1.t && st2.frames > st1.frames, 'the game kept running through the edit (no reload)', `${st1.t} → ${st2.t}`);

  // shot, refresh, signals
  const s = await sh('game shot /tmp/s.png && ls -la /tmp/s.png');
  check(s.code === 0 && / \d{4,} /.test(s.out), 'game shot writes a PNG', s.out);
  const r = await sh('game refresh --keep player');
  check(/refreshed in [\d.]+ ms/.test(r.out), 'Refresh Scene', r.out);

  // tiles
  await page.locator('.sd-gamestudio [data-mode=tiles]').click();
  await page.waitForFunction(() => /\d+ variants/.test(document.querySelector('.sd-gamestudio .gs-badge')?.textContent ?? ''), null, { timeout: 120_000 }).catch(() => {});
  const tiles = await studio(() => document.querySelectorAll('.sd-gamestudio .gs-huds > div').length);
  check(tiles >= 8, `tile mode shows ${tiles} variants (8 asked)`);
  await shot(page, 'tiles');

  // the agents' overlay
  await page.locator('.sd-gamestudio [data-mode=play]').click();
  await page.locator('.sd-gamestudio [data-act=agents]').first().click();
  await page.waitForFunction(() => document.querySelector('.sd-gamestudio .gs-overlay')?.style.display === 'flex', null, { timeout: 5000 });
  const rows = () => [...document.querySelectorAll('.sd-gamestudio .gs-terms .xterm-rows > div')].map((r) => r.textContent).join('\n');
  await page.waitForFunction((src) => new Function(`return (${src})()`)().match(/Claude Code|❯/), rows.toString(), { timeout: 120_000 }).catch(() => {});
  const ov = await studio(rows);
  check(/Claude Code|❯/.test(ov), "the panel runs Claude Code in the game's folder", ov.trim().slice(-400));
  // no sign-in here: the prompt waits for it, and the studio says so
  await page.waitForFunction(() => /Sign in|ready|working|done/.test(document.querySelector('.sd-gamestudio .gs-status')?.textContent ?? ''), null, { timeout: 60_000 }).catch(() => {});
  const status = await studio(() => document.querySelector('.sd-gamestudio .gs-status').textContent);
  console.log(`agent status: ${status}`);
  check(/Sign in|working|done/.test(status), 'the toolbar says what Claude is doing (here: waiting for a sign-in)', status);
  // on the desktop profile the studio is a window: Full screen covers the page, Desktop leaves it (maximized over the desktop)
  await page.locator('.sd-gamestudio [data-act=full]').click();
  const full = await studio(() => { const r = document.querySelector('.sd-win.gs-full')?.getBoundingClientRect(); return !!r && r.width === innerWidth && r.height === innerHeight; });
  check(full, 'Full screen covers the whole page');
  await page.locator('.sd-gamestudio [data-act=full]').click();
  const out = await studio(() => ({ full: !!document.querySelector('.sd-win.gs-full'), state: window.__tabcomputer.desktop.windows().find((w) => w.appId === 'gamestudio')?.state, label: document.querySelector('.sd-gamestudio [data-act=full]').textContent }));
  check(!out.full && out.state === 'maximized' && /Full screen/.test(out.label), 'Desktop leaves full screen (the desktop shows around the studio)', JSON.stringify(out));
  await shot(page, 'agents');
} catch (e) {
  check(false, 'the run', e?.stack || String(e));
} finally {
  await browser.close();
}
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
