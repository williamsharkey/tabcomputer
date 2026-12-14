// Run against a build. The fixture serves only the parent page.
import assert from 'node:assert/strict';
import { chromiumPath, loadPlaywright } from './_browser.mjs';

const base = new URL(process.argv[2] || 'http://localhost:5299/');
const browser = await loadPlaywright().chromium.launch({ executablePath: chromiumPath('/opt/pw-browsers/chromium') });
try {
  for (const mode of ['plain', 'delegated', 'denied']) {
    const isolated = mode === 'delegated';
    const page = await browser.newPage();
    const optional = [], workers = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (/^\/(claude-releases|claude-vm-layout|pkg|gui|debian)\//.test(path)) optional.push(path);
    });
    page.on('worker', worker => workers.push(worker.url()));
    const host = new URL('/worker-required-test', base).href;
    await page.route(host, route => route.fulfill({
      contentType: 'text/html',
      headers: mode === 'plain' ? {} : {
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'require-corp',
      },
      body: '<iframe allow="cross-origin-isolated ' + (mode === 'denied' ? "'none'" : "'self'") + '" src="/?ui=terminal&preinstall=manual"></iframe>',
    }));
    await page.goto(host);
    const frame = await (await page.waitForSelector('iframe')).contentFrame();
    await frame.waitForFunction(() => window.__tabcomputer?.terminal && !sessionStorage.getItem('tabcomputer-boots-unfinished'), null, { timeout: 60000 });
    const sh = cmd => frame.evaluate(async cmd => {
      const s = window.__tabcomputer.shell.fork();
      s.terminal = null;
      s.env.TABCOMPUTER_REQUIRE_WORKER = '1';
      let out = '';
      const write = x => { out += x; };
      return { code: await s.execute(cmd, write, write), out };
    }, cmd);
    const report = JSON.parse((await sh('doctor --embed --offline --json')).out);
    assert.equal(report.policy.manualPreinstall, true);
    assert.equal(report.capabilities.isolated, isolated);
    assert.equal(report.runtime.node, isolated ? 'worker' : 'page');
    assert.equal(report.policy.requireWorker, true);
    const result = await sh('node -e "console.log(7654321)"');
    if (isolated) {
      assert.equal(result.code, 0, result.out);
      assert.match(result.out, /7654321/);
      assert.ok(workers.some(url => /guest-entry/.test(url)), 'Node worker was started');
    } else {
      assert.notEqual(result.code, 0);
      assert.match(result.out, /worker is required/);
      assert.doesNotMatch(result.out, /7654321/);
      assert.match((await sh('claude --vm')).out, /worker is required/);
    }
    assert.equal((await sh('echo ready')).out.trim(), 'ready');
    if (mode === 'plain') await page.waitForTimeout(25000);
    assert.deepEqual(optional, []);
    console.log('ok', mode, report.runtime.node);
    await page.close();
  }
} finally { await browser.close(); }
