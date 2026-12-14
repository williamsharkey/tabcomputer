// Previews of in-tab servers on the desktop (docs/DESKTOP.md "Previews"), in Chromium:
//   serve open    a Preview window (beside the Terminal) renders the served page
//   stop/restart  --keep-window preserves it for a restart; plain stop closes it
//   listening     a node server that starts by itself gets an "Open Preview" offer, not a
//                 window; the offer opens one, and goes away when the server does
// tests/browser/vite-react.mjs covers a Vite + React app with HMR in the same window.
//
//   npm run build && PORT=5299 STATIC_DIR=$PWD/dist node server.mjs &
//   node tests/browser/previews.mjs [URL] [--shots DIR]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromiumPath, loadPlaywright } from './_browser.mjs';
const require = createRequire(import.meta.url);
let pw;
pw = loadPlaywright();
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const shots = opt('--shots');
const url = args[0] || 'http://localhost:5299/';
if (shots) mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); };

const browser = await pw.chromium.launch({ executablePath: chromiumPath('/opt/pw-browsers/chromium') });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.addInitScript(() => { try { localStorage.setItem('tabcomputer-desktop-welcome', '1'); } catch {} });
await page.goto(url);
await page.waitForFunction(() => window.__tabcomputer?.terminal && !document.querySelector('.sd-booting'), null, { timeout: 60_000 });
await page.waitForTimeout(1000);
const side = (cmd, wait = true) => page.evaluate(async ([cmd, wait]) => {
  const s = window.__tabcomputer.shell.fork(); s.terminal = null; let o = '';
  const p = s.execute(cmd, x => { o += x; }, x => { o += x; });
  if (!wait) return { code: 0, o: '' };
  return { code: await p, o };
}, [cmd, wait]);
const frameText = async (port) => {
  const el = await page.$(`.sd-preview iframe[data-virtual-port="${port}"]`);
  const f = await el?.contentFrame();
  return f ? f.evaluate(() => document.body?.innerText ?? '').catch(() => '') : '';
};
const until = async (fn, ms = 15_000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return v; await page.waitForTimeout(200); } };

// serve open
await side(`mkdir -p /tmp/site && printf '<h1>Static site</h1>' > /tmp/site/index.html`);
await page.evaluate(async () => {
  const { fs } = window.__tabcomputer;
  await fs.writeFile('/tmp/site/form.html', `<input id="name"><button onclick="setTimeout(()=>document.querySelector('h1').textContent=document.querySelector('input').value,90)">Save</button><h1>Waiting</h1>`);
  await fs.writeFile('/tmp/steps.js', `
    await goto('/form.html');
    await waitFor('#name');
    await fill('#name', 'Ada $1');
    await click('button');
    await expect('h1', /Ada/);
    if (await text('h1') !== 'Ada $1') throw Error('wrong text');
    if (!(await snap()).includes('Save')) throw Error('missing button');
    await shot('/tmp/heading.png', 'h1');
    await reload();
    await expect('h1', 'Waiting');
  `);
});
await side('serve /tmp/site 8080');
check('wait for existing preview port and file', (await side('wait-for-port 8080 0 && wait-for-file /tmp/site/index.html 0')).code === 0);
check('wait fails when a file never arrives', (await side('wait-for-file /tmp/no-such-file 20')).code === 1);
check('profile runs without a remote', (await side('profile start && profile mark preview && profile stop')).code === 0);
const opened = await side('serve open 8080');
check('serve open', opened.code === 0, opened.o.trim().replace(/\s+/g, ' '));
check('preview renders the page', !!await until(async () => /Static site/.test(await frameText(8080))), await frameText(8080));
const layout = await page.evaluate(() => window.__shiroDesktop.visibleOrder().map(w => `${w.appId}:${w.state}`).join(' '));
check('beside the Terminal', /preview:snapped-right/.test(layout) && /terminal:snapped-left/.test(layout), layout);
check('in the dock while open', !!await page.$('.sd-dock-item[data-app=preview].sd-running'));
if (shots) await page.screenshot({ path: join(shots, 'preview-window.png') });

// Capture is injected before the preview's scripts, and page actions read it.
const diagnostics = await page.evaluate(() => {
  const w = document.querySelector('.sd-preview iframe[data-virtual-port="8080"]').contentWindow;
  const present = !!w.__tcCapture; w.console.log('preview capture ready'); return present;
});
check('preview capture installed at load', diagnostics);
const log = await side('page :8080 console');
check('page console reads the preview', log.code === 0 && log.o.includes('preview capture ready'), log.o.trim());
const snap = await side('page :8080 snap');
check('page snap reads the heading', snap.code === 0 && /heading \"Static site\"/.test(snap.o), snap.o.trim());

// stop / restart
const captured = await side('page :8080 shot /tmp/preview-shot.png');
check('page shot saves the preview', captured.code === 0 && /\.png \d+x\d+ \d+ bytes/.test(captured.o), captured.o.trim());
check('the saved file is PNG', await page.evaluate(async () => {
  try {
    const bytes = await window.__tabcomputer.fs.readFile('/tmp/preview-shot.png');
    return bytes.length > 100 && [...bytes.slice(0, 8)].join(',') === '137,80,78,71,13,10,26,10';
  } catch { return false; }
}));
const flow = await side('page :8080 run /tmp/steps.js');
check('run navigates, fills, checks, captures a heading and reloads', flow.code === 0 && flow.o.includes('10 expect h1') && flow.o.includes('/tmp/heading.png'), flow.o);
const failedStep = await side(`page :8080 run - --timeout 100 <<'JS'
await expect('h1', 'wrong')
await goto('/')
JS`);
check('stdin stops on first failure', failedStep.code === 1 && failedStep.o.includes('wrong') && (await side('page :8080 text h1')).o.trim() === 'Waiting', failedStep.o);
const queued = await side(`echo 'expect("h1","wrong"); goto("/")' | page :8080 run - --timeout 100`);
check('a missing await cannot hide a failure', queued.code === 1 && queued.o.includes('wrong') && (await side('page :8080 text h1')).o.trim() === 'Waiting', queued.o);
check('goto stays inside the preview', (await side('page :8080 goto https://example.org/')).code !== 0);
check('goto returns to the index', (await side('page :8080 goto /')).code === 0 && (await side('page :8080 text h1')).o.trim() === 'Static site');
await side('serve stop 8080 --keep-window');
check('marked stopped', !!await until(() => page.$('.sd-preview-stopped')), await page.evaluate(() => window.__shiroDesktop.visibleOrder().find(w => w.appId === 'preview')?.title));
if (shots) await (await page.$('.sd-win.sd-focused, .sd-win')).screenshot({ path: join(shots, 'preview-stopped.png') });
await side('serve /tmp/site 8080');
check('reloads when it is back', !!await until(async () => !(await page.$('.sd-preview-stopped')) && /Static site/.test(await frameText(8080))));
await side('serve stop 8080');
check('plain stop closes the preview before returning', !(await page.$('.sd-preview iframe[data-virtual-port="8080"]')));

// a node server that starts by itself: an offer
await side(`node -e "require('http').createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1>Node says hi</h1>'); }).listen(3000)"`, false);
const toast = await until(() => page.$('.sd-preview-toast'));
check('listening: an offer, not a window', !!toast && !(await page.$('.sd-preview iframe[data-virtual-port="3000"]')), toast ? await toast.innerText() : 'no offer');
if (shots && toast) await toast.screenshot({ path: join(shots, 'preview-offer.png') });
await page.click('.sd-preview-toast [data-act=open]');
check('the offer opens a preview', !!await until(async () => /Node says hi/.test(await frameText(3000))));
check('the offer is gone', !(await page.$('.sd-preview-toast')));

await browser.close();
const failed = results.filter(x => !x).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
