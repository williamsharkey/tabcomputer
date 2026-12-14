// node tests/browser/codex.mjs URL [--boot-only] [--with-claude-pack]
// A clean Chromium profile. Downloads the real pinned Linux release once.
// No account, keys or model calls. The second launch refuses npm requests.
import assert from 'node:assert/strict';
import { chromiumPath, loadPlaywright } from './_browser.mjs';
const browser = await loadPlaywright().chromium.launch({ executablePath: chromiumPath('/opt/pw-browsers/chromium') });
const url = process.argv[2] || 'http://localhost:5299/';
const bootOnly = process.argv.includes('--boot-only');
const asset = /(?:assets\/(?:codex|install-worker)-|registry\.npmjs\.org\/.*codex)/;
try {
  const page = await browser.newPage();
  const requests = [], workers = [];
  let packWorkers = 0;
  page.on('worker', w => { if (/\/pack-worker-/.test(w.url())) packWorkers++; });
  page.on('worker', w => { if (asset.test(w.url())) workers.push(w.url()); });
  page.on('request', r => { if (asset.test(r.url())) requests.push(r.url()); });
  page.on('pageerror', e => console.error('page error', e.message.slice(0, 180)));
  const boot = async () => {
    await page.waitForFunction(() => window.__tabcomputer?.shell && !document.querySelector('.sd-booting'));
    await page.waitForTimeout(650);
    console.log('boot ms', await page.evaluate(() => ({
      firstPaint: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime),
      desktop: Math.round(performance.getEntriesByName('shiro:desktop:end')[0]?.startTime),
      load: Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd),
    })));
  };
  const sh = cmd => page.evaluate(async cmd => {
    const s = window.__tabcomputer.shell.fork(); s.terminal = null;
    let out = '', err = '';
    const start = performance.now();
    const code = await s.execute(cmd, x => out += x, x => err += x);
    return { code, out: out.trim(), err: err.trim(), ms: Math.round(performance.now() - start) };
  }, cmd);
  await page.goto(url);
  await boot();
  assert.deepEqual([...requests, ...workers], [], 'nothing related to Codex loads during startup');
  if (!bootOnly) {
    await page.evaluate(() => {
      const probe = window.codexProbe = { gaps: [], keys: [], tasks: [] };
      let last = performance.now();
      setInterval(() => { const now = performance.now(); probe.gaps.push(now - last); last = now; }, 20);
      window.addEventListener('keydown', e => probe.keys.push(performance.now() - e.timeStamp), true);
      new PerformanceObserver(list => probe.tasks.push(...list.getEntries().map(e => Math.round(e.duration)))).observe({type:'longtask'});
    });
    const launch = sh('codex --version');
    let running = true;
    const inputs = (async () => {
      while (running) {
        await page.keyboard.press('Shift');
        await page.waitForTimeout(120);
      }
    })();
    const first = await launch.finally(() => { running = false; });
    await inputs;
    console.log('first', first, await page.evaluate(() => {
      const p = window.codexProbe;
      return { keys: p.keys.length, maxKeyMs: Math.round(Math.max(...p.keys)), maxTimerGapMs: Math.round(Math.max(...p.gaps)), longTasks: p.tasks };
    }));
    assert.equal(first.code, 0);
    assert.match(first.out, /^codex-cli \d/);
    assert.equal(workers.length, 1);
    if (process.argv.includes('--with-claude-pack')) {
      const claude = await sh('claude --vm --version');
      assert.equal(claude.code, 0, claude.err);
      assert.match(claude.out, /\d+\.\d+\.\d+/);
      assert.equal(packWorkers, 1, 'prepared Claude modules were processed off the page');
      assert.ok(await page.evaluate(async () => (await (await caches.open('tabcomputer-claude-vm')).keys()).length));
      console.log('background Claude pack ready', claude.out);
    }
    const attempts = requests.filter(url => url.includes('registry.npmjs.org')).length;
    console.log('npm requests', attempts);
    await page.route('https://registry.npmjs.org/**', route => route.abort());
    await page.reload();
    await boot();
    const next = await sh('codex --version');
    console.log('cached', next);
    assert.equal(next.code, 0);
    assert.equal(next.out, first.out);
    assert.equal(workers.length, 1, 'no unpacking on subsequent launches');
    assert.equal(attempts, 1);
    const start = Date.now();
    await page.evaluate(() => window.__shiroDesktop.openApp('codex'));
    await page.waitForFunction(() => window.__shiroDesktop.windows().some(w =>
      /Welcome to Codex|Sign in with ChatGPT|Sign in with your ChatGPT|OpenAI Codex|trust the contents/i.test(w.content?.activeTerminal?.()?.getBufferContent() || '')
    ), null, {timeout: 60000}).catch(async e => {
      console.error(await page.evaluate(() => window.__shiroDesktop.windows().map(w => w.content?.activeTerminal?.()?.getBufferContent()?.slice(-520))));
      throw e;
    });
    console.log('dock to Codex screen ms', Date.now() - start);
    assert.equal(workers.length, 1);
    assert.equal(requests.filter(url => url.includes('registry.npmjs.org')).length, attempts);
  }
} finally { await browser.close(); }
