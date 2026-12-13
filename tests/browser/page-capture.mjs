// Verify capture in the preview's own realm, including reused XHRs and bounded history.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { loadPlaywright, chromiumPath } from './_browser.mjs';
const bundle = await build({ entryPoints: ['src/commands/page-capture.ts'], bundle: true,
  write: false, format: 'iife', globalName: 'capture', platform: 'browser' });
const browser = await loadPlaywright().chromium.launch({ executablePath: chromiumPath(), args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.route('http://capture.test/**', route => route.fulfill({
    status: route.request().url().endsWith('/missing') ? 404 : 200,
    contentType: 'text/html', body: '<!doctype html><title>Capture</title>' }));
  await page.goto('http://capture.test/');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const { cap, installedNow } = capture.captureOf(window);
    console.log('startup output'); console.warn('warning'); console.error('first error');
    await fetch('/missing');
    const x = new XMLHttpRequest();
    for (let i = 0; i < 2; i++) {
      await new Promise(resolve => { x.addEventListener('loadend', resolve, { once: true }); x.open('GET', '/xhr'); x.send(); });
      // Let the whole loadend dispatch finish before reusing the request.
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    const initial = { installedNow, console: capture.consoleText(window, cap), errors: capture.errorsText(window, cap),
      failed: capture.networkText(window, cap, true), xhrs: cap.entries.filter(e => e.via === 'xhr').length };
    for (let i = 0; i < 510; i++) console.error('error ' + i);
    const before = capture.errorCount(cap); console.error('after ring full');
    const bounded = { size: cap.entries.length, delta: capture.errorCount(cap) - before };
    capture.clearCapture(window, cap);
    const cleared = capture.consoleText(window, cap);
    console.log('after clear');
    return { initial, bounded, cleared, after: capture.consoleText(window, cap) };
  });
  assert.equal(result.initial.installedNow, true);
  assert.match(result.initial.console, /startup output/);
  assert.match(result.initial.errors, /first error/);
  assert.match(result.initial.failed, /404.*\/missing/);
  assert.equal(result.initial.xhrs, 2);
  assert.deepEqual(result.bounded, { size: 500, delta: 1 });
  assert.equal(result.cleared, '');
  assert.match(result.after, /after clear/);
  console.log('PASS: console, errors, HTTP failures, reused XHR, bounded history, error count and immediate clear');
} finally { await browser.close(); }
