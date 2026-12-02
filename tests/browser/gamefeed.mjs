// Game Feed (docs/GAMEFEED.md, gamefeed.tabcomputer.com) in Chromium, on a desktop and an
// iPhone-sized touch screen: the grid fills with live games and prompt cards (never black), taps
// heart / thumbs-down / pick / pin, New keeps at most half and makes the rest, typed prompts stick,
// back and forward, a game plays full size and closes. Claude isn't signed in here: the cells wait
// for it and the sign-in shows when New asks for games.
//   npm run build && npx vite preview --port 5311 &
//   node tests/browser/gamefeed.mjs [http://localhost:5311/] [--shots DIR]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromiumPath, loadPlaywright } from './_browser.mjs';
const { chromium, devices } = loadPlaywright();
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const shots = opt('--shots');
const base = args[0] || 'http://localhost:5311/';
if (shots) mkdirSync(shots, { recursive: true });
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `: ${detail}` : ''}`); if (!ok) failures++; };
const browser = await chromium.launch({ executablePath: chromiumPath('/opt/pw-browsers/chromium'), args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });

async function session(name, contextOpts) {
  const ctx = await browser.newContext(contextOpts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${name} pageerror]`, e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[${name} console]`, m.text().slice(0, 240)); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: join(shots, `${name}-${n}.png`) }); };
  await page.goto(new URL('/?profile=gamefeed', base).toString());
  await page.waitForFunction(() => document.querySelector('.gf') && window.__tabcomputer?.terminal, null, { timeout: 90_000 });
  const feed = (fn, arg) => page.evaluate(fn, arg);
  // the first generation: every cell shown, games loaded on the stage
  await page.waitForFunction(() => { const f = document.querySelector('.gf').__feed; const cells = f?.state.gens[f.state.at] ?? []; return cells.length >= 4 && f.stage.tiles.length === cells.filter((id) => f.state.cells[id].kind === 'game').length; }, null, { timeout: 90_000 });
  await page.waitForTimeout(1200);
  await shot('first');
  return { ctx, page, feed, shot };
}
const snap = () => {
  const root = document.querySelector('.gf'); const f = root.__feed; const s = f.state;
  const ids = s.gens[s.at];
  const rects = [...root.querySelectorAll('.gf-cell')].map((el) => { const r = el.getBoundingClientRect(); return { id: el.dataset.id, kind: el.dataset.kind, w: r.width, h: r.height, sel: el.classList.contains('sel') }; });
  return { ids, kinds: ids.map((id) => s.cells[id].kind), rects, at: s.at, gens: s.gens.length, tiles: f.stage.tiles.length, waiting: f.builder.waiting, queued: f.builder.queue.length + f.builder.running.size, full: (() => { const r = document.querySelector('.sd-win.gf-full')?.getBoundingClientRect(); return !!r && r.width >= innerWidth - 1; })() };
};

try {
  for (const [name, opts, want] of [
    ['desktop', { viewport: { width: 1440, height: 900 } }, { min: 9, max: 12 }],
    ['iphone', { ...devices['iPhone 13'] }, { min: 4, max: 6 }],
  ]) {
    const { ctx, page, feed, shot } = await session(name, opts);
    let s = await feed(snap);
    check(s.full, `${name}: gamefeed opens Game Feed full screen`);
    check(s.ids.length >= want.min && s.ids.length <= want.max, `${name}: a grid of ${want.min}-${want.max} cells for the screen`, `${s.ids.length}`);
    check(s.kinds.includes('game') && s.kinds.includes('prompt'), `${name}: games and prompt cards`, s.kinds.join(','));
    const aspects = s.rects.map((r) => r.w / r.h);
    check(aspects.every((a) => a > 0.55 && a < 1.8), `${name}: cells are roughly square`, aspects.map((a) => a.toFixed(2)).join(' '));
    check(s.tiles === s.kinds.filter((k) => k === 'game').length, `${name}: every game cell runs a live game (a template copy, never black)`, `${s.tiles} tiles`);
    // not black: the canvas has color where the games are
    const lit = await page.evaluate(async () => {
      const f = document.querySelector('.gf').__feed; let lit = 0;
      for (let i = 0; i < f.stage.tiles.length; i++) {
        const blob = await f.stage.shot(i); const bmp = await createImageBitmap(blob);
        const o = document.createElement('canvas'); o.width = 32; o.height = 32; const x = o.getContext('2d'); x.drawImage(bmp, 0, 0, 32, 32);
        const d = x.getImageData(0, 0, 32, 32).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] > 60) n++;
        if (n / 1024 > 0.2) lit++;
      }
      return lit / Math.max(1, f.stage.tiles.length);
    });
    check(lit === 1, `${name}: every game is drawn (not black)`, lit.toFixed(2));
    // Claude isn't signed in here: the builder waits and says so
    // (on a server that can't send Claude Code, it is never installed: the builder keeps waiting for it)
    await page.waitForFunction(() => { const b = document.querySelector('.gf').__feed.builder; return b.waiting || b.installing; }, null, { timeout: 120_000 }).catch(() => {});
    const status = await page.textContent('.gf-status');
    const signinNeeded = /Connect Claude/.test(status ?? '');
    check(signinNeeded || /Getting Claude ready/.test(status ?? ''), `${name}: with no Claude yet, the status says so (and no cell is marked failed)`, status);
    check(!(await page.$$eval('.gf-chip', (els) => els.some((e) => /kept as it was/.test(e.textContent)))), `${name}: cells wait for Claude, not failed`);

    // taps: heart the first game, pin the second, thumbs-down a card, pick a card and a game
    const tap = async (id, act) => { const sel = `.gf-cell[data-id="${id}"]${act ? ` [data-do="${act}"]` : ''}`; await page.tap?.(sel).catch(() => page.click(sel)) ?? page.click(sel); };
    const games = s.ids.filter((_, i) => s.kinds[i] === 'game'), cards = s.ids.filter((_, i) => s.kinds[i] === 'prompt');
    const click = (sel) => page.click(sel);
    await click(`.gf-cell[data-id="${games[0]}"] [data-do="heart"]`);
    await click(`.gf-cell[data-id="${games[1]}"] [data-do="pin"]`);
    await click(`.gf-cell[data-id="${cards[0]}"]`); // pick
    if (games[2]) await click(`.gf-cell[data-id="${games[2]}"] [data-do="down"]`);
    const marks = await feed((ids) => { const s = document.querySelector('.gf').__feed.state; return ids.map((id) => ({ heart: !!s.cells[id].heart, pinned: !!s.cells[id].pinned, selected: !!s.cells[id].selected, down: !!s.cells[id].down })); }, [games[0], games[1], cards[0], games[2]]);
    check(marks[0].heart && marks[1].pinned && marks[2].selected && (!games[2] || marks[3].down), `${name}: ♥, 📌, pick and 👎 mark the cells`, JSON.stringify(marks));
    await shot('tapped');

    // a typed prompt: a card at once, picked, and it stays through New
    await page.fill('.gf-input', 'a racing snail with a jetpack');
    await page.press('.gf-input', 'Enter');
    await page.waitForTimeout(400);
    s = await feed(snap);
    const typedId = s.ids[0];
    check((await feed((id) => document.querySelector('.gf').__feed.state.cells[id].text, typedId)) === 'a racing snail with a jetpack', `${name}: a typed prompt becomes the first card`);

    // New: at least half new; hearts, pins and the typed prompt stay; the thumbs-down goes
    const before = new Set(s.ids);
    await click('[data-act="new"]');
    await page.waitForFunction((n) => document.querySelector('.gf').__feed.state.gens.length > n, s.gens, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const s2 = await feed(snap);
    const fresh = s2.ids.filter((id) => !before.has(id)).length;
    check(fresh >= Math.ceil(s2.ids.length / 2), `${name}: New makes at least half the grid new`, `${fresh} of ${s2.ids.length}`);
    check(s2.ids.includes(games[0]) && s2.ids.includes(games[1]) && s2.ids.includes(typedId), `${name}: the heart, the pin and the typed prompt stay`, JSON.stringify({ heart: s2.ids.includes(games[0]), pin: s2.ids.includes(games[1]), typed: s2.ids.includes(typedId) }));
    check(!games[2] || !s2.ids.includes(games[2]), `${name}: the thumbs-down is gone`);
    const mixed = await feed(() => { const s = document.querySelector('.gf').__feed.state; return s.gens[s.at].map((id) => s.cells[id]).filter((c) => c.kind === 'game' && c.born === s.gens.length - 1).map((c) => c.text); });
    const pickedCard = await feed((id) => document.querySelector('.gf').__feed.state.cells[id].text, cards[0]);
    check(mixed.length > 0 && mixed.filter((t) => t.includes('racing snail') || t.includes(pickedCard)).length >= Math.ceil((mixed.length * 2) / 3), `${name}: the picked prompts (typed and card) go into two thirds of the new games`, mixed.join(' | ').slice(0, 200));
    const signin = await page.evaluate(() => getComputedStyle(document.querySelector('.gf-signin')).display);
    if (signinNeeded) {
      check(signin === 'flex', `${name}: New with no Claude sign-in opens the sign-in`, signin);
      // Claude's own sign-in, in the panel
      const login = await page.waitForFunction(() => /Select login method|Paste code here|login/i.test(document.querySelector('.gf-signin .gf-term')?.textContent ?? ''), null, { timeout: 120_000 }).then(() => true, () => false);
      check(login, `${name}: the panel shows Claude's sign-in`);
    }
    await shot('new');
    if (signin === 'flex') await click('[data-act="signin-close"]');

    // back and forward
    await click('[data-act="back"]');
    await page.waitForTimeout(600);
    const s3 = await feed(snap);
    check(s3.at === s2.at - 1 && s3.ids.join() === s.ids.join(), `${name}: back shows the previous generation`, `${s3.at}`);
    await click('[data-act="fwd"]');
    await page.waitForTimeout(600);
    check((await feed(snap)).at === s2.at, `${name}: forward comes back`);

    // play a game full size, then back to the grid
    await page.waitForTimeout(800);
    const g = s2.ids.find((id, i) => s2.kinds[i] === 'game');
    await click(`.gf-cell[data-id="${g}"] [data-do="play"]`);
    await page.waitForTimeout(800);
    const p = await page.evaluate(() => ({ play: getComputedStyle(document.querySelector('.gf-play')).display, tiles: document.querySelector('.gf').__feed.stage.tiles.length, chips: document.querySelectorAll('.gf-chips button').length }));
    check(p.play === 'block' && p.tiles === 1 && p.chips >= 4, `${name}: ▶ plays one game full size, with change chips`, JSON.stringify(p));
    await shot('play');
    await click('[data-act="close"]');
    await page.waitForTimeout(1200);
    const back = await feed(snap);
    check(back.tiles === back.kinds.filter((k) => k === 'game').length, `${name}: ✕ returns to the grid with every game`, `${back.tiles}`);

    // a reload keeps the feed (state in this browser)
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.gf')?.__feed?.state.gens.length > 1, null, { timeout: 90_000 });
    const s4 = await feed(snap);
    check(s4.ids.join() === s2.ids.join(), `${name}: a reload brings back the same feed`);
    await ctx.close();
  }
} catch (e) {
  console.log('FAIL', e?.stack ?? e);
  failures++;
} finally {
  await browser.close();
}
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
