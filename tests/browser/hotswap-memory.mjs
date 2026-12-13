// Repeated test runs must release their module scope (#180). No server needed.
// node tests/browser/hotswap-memory.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { chromiumPath, loadPlaywright } from './_browser.mjs';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../../src/hotswap/test-runner.ts', import.meta.url))],
  bundle: true, write: false, platform: 'browser', format: 'iife',
  globalName: 'testRunner', target: 'es2022', logLevel: 'silent',
});
const { chromium } = loadPlaywright();
const browser = await chromium.launch({ executablePath: chromiumPath(), args: ['--no-sandbox', '--js-flags=--expose-gc'] });
try {
  const page = await browser.newPage();
  await page.route('http://hotswap.test/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>memory test</title>' }));
  await page.goto('http://hotswap.test/');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const refs = [];
    for (let i = 0; i < 8; i++) {
      const sum = await testRunner.runTestBundle(`
        const payload = new Array(2000000).fill(17);
        await Promise.resolve();
        globalThis.__tcMemoryProbe = new WeakRef(payload);
        globalThis.__tcTestApi.it('payload survives through the test', () => {
          globalThis.__tcTestApi.expect(payload[1999999]).toBe(17);
        });
      `, { onResult: () => refs.push(globalThis.__tcMemoryProbe) });
      if (sum.passed !== 1) throw new Error(JSON.stringify(sum));
    }
    // Weak references are kept alive until the end of their current job.
    for (let i = 0; i < 5; i++) { await new Promise(r => setTimeout(r, 10)); gc(); }
    return { runs: refs.length, retained: refs.filter(ref => ref.deref()).length };
  });
  assert.equal(result.runs, 8);
  assert.equal(result.retained, 0, 'completed suite scopes must be collectable');
  console.log(`PASS: ${result.runs} completed test scopes reclaimed in Chromium`);
} finally {
  await browser.close();
}
