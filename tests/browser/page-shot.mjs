// Render a real preview, capture PNGs, and check pixels rather than only file headers.
// node tests/browser/page-shot.mjs [output-directory]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromiumPath, loadPlaywright } from './_browser.mjs';

const out = resolve(process.argv[2] || '/tmp/tabcomputer-page-shot');
await mkdir(out, { recursive: true });
const bundle = await build({ entryPoints: [fileURLToPath(new URL('../../src/commands/page-shot.ts', import.meta.url))],
  bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'shot', target: 'es2022' });
const { chromium } = loadPlaywright();
const browser = await chromium.launch({ executablePath: chromiumPath(), args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await page.route('http://shot.test/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Screenshot checks</title>' }));
  await page.goto('http://shot.test/');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(async () => {
    const f = document.createElement('iframe');
    f.id = 'preview'; f.style.cssText = 'width:400px;height:300px;border:0';
    const loaded = new Promise(resolve => { f.onload = resolve; });
    f.srcdoc = `<!doctype html><style>
      *{box-sizing:border-box}html,body{margin:0;font:18px sans-serif;background:white}
      #red{height:100px;background:rgb(240,20,30);padding:12px}
      #red::after{content:' screenshot';font-weight:bold}
      #blue{height:100px;background:rgb(20,40,230)}
      #tail{height:700px;background:rgb(20,200,60)}
    </style><div id="red">tabcomputer</div><div id="blue"><canvas width="40" height="40"></canvas><input value="before"><img width="40" height="40"></div><div id="tail">Below the fold</div>`;
    document.body.appendChild(f); await loaded;
    const d = f.contentDocument;
    const ctx = d.querySelector('canvas').getContext('2d'); ctx.fillStyle = '#ff00ff'; ctx.fillRect(0, 0, 40, 40);
    d.querySelector('input').value = 'edited form';
    const image = d.querySelector('img');
    const c = document.createElement('canvas'); c.width = 40; c.height = 40;
    const ic = c.getContext('2d'); ic.fillStyle = '#ffff00'; ic.fillRect(0, 0, 40, 40);
    image.src = c.toDataURL(); await image.decode();
  });
  const capture = async (name, options = {}) => {
    const result = await page.evaluate(async options => {
      const f = document.querySelector('#preview');
      const { selector, ...rest } = options;
      if (selector) rest.target = f.contentDocument.querySelector(selector);
      const result = await shot.capturePreview(f, rest);
      const bitmap = await createImageBitmap(new Blob([result.png], { type: 'image/png' }));
      const c = document.createElement('canvas'); c.width = bitmap.width; c.height = bitmap.height;
      const ctx = c.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close();
      const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
      return { width: result.width, height: result.height, warnings: result.warnings,
        top: pixel(c.width - 10, 10), middle: pixel(c.width - 10, Math.min(150, c.height - 10)),
        canvas: pixel(10, Math.min(110, c.height - 10)), png: [...result.png] };
    }, options);
    await writeFile(resolve(out, name + '.png'), Buffer.from(result.png));
    delete result.png;
    return result;
  };
  const viewport = await capture('viewport');
  assert.deepEqual([viewport.width, viewport.height], [400, 300]);
  assert.deepEqual(viewport.top, [240, 20, 30]);
  assert.deepEqual(viewport.middle, [20, 40, 230]);
  assert.deepEqual(viewport.canvas, [255, 0, 255]);
  const full = await capture('full', { full: true });
  assert.equal(full.height, 900);
  const crop = await capture('element', { selector: '#red', scale: 2 });
  assert.deepEqual([crop.width, crop.height], [800, 200]);
  assert.deepEqual(crop.top, [240, 20, 30]);
  await page.evaluate(() => document.querySelector('#preview').contentWindow.scrollTo(0, 500));
  const scrolled = await capture('scrolled', { allowBlank: true });
  assert.deepEqual(scrolled.top, [20, 200, 60]);
  const errors = await page.evaluate(async () => {
    const f = document.querySelector('#preview');
    const errors = [];
    for (const options of [{ scale: Infinity }, { scale: NaN }, { scale: 10 }]) {
      try { await shot.capturePreview(f, options); errors.push('unexpected success'); } catch (e) { errors.push(e.message); }
    }
    f.contentDocument.body.innerHTML = ''; f.contentWindow.scrollTo(0, 0);
    try { await shot.capturePreview(f); errors.push('unexpected success'); } catch (e) { errors.push(e.message); }
    return errors;
  });
  assert(errors.slice(0, 3).every(message => message.includes('scale must be')));
  assert.match(errors[3], /nothing visible to capture/);
  console.log(`PASS: viewport, full page, element at 2x, scrolled viewport, canvas pixels, invalid scales and blank-image refusal; PNGs in ${out}`);
} finally {
  await browser.close();
}
