// Standalone real-layout checks for the locators used by page actions and screenshots.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { loadPlaywright, chromiumPath } from './_browser.mjs';

const bundle = await build({ entryPoints: ['src/commands/page-snap.ts'], bundle: true,
  write: false, format: 'iife', globalName: 'snap', platform: 'browser' });
const browser = await loadPlaywright().chromium.launch({ executablePath: chromiumPath(), args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    const loaded = new Promise(resolve => frame.onload = resolve);
    frame.srcdoc = '<h1>Todos</h1><label for="task">New todo</label><input id="task"><button id="add">Add</button><button hidden>Hidden</button><button disabled id="disabled">Disabled</button><ul><li><div><button id="nested">Nested</button></div></li></ul><p>Shown <span aria-hidden="true">Secret</span></p>';
    document.body.append(frame); await loaded;
    const doc = frame.contentDocument;
    const tree = snap.snapshot(doc).text;
    const ref = /\[(e\d+)\] button "Add"/.exec(tree)[1];
    const ids = [];
    for (const target of [ref, 'text=Add', 'role=button[name="Add"]', '#add']) {
      ids.push((await snap.locate(frame, target, { enabled: true })).el.id);
    }
    setTimeout(() => {
      const b = doc.createElement('button'); b.id = 'late'; b.textContent = 'Late'; doc.body.append(b);
    }, 120);
    ids.push((await snap.locate(frame, 'text=Late', { timeoutMs: 1000 })).el.id);
    const errors = [];
    for (const target of ['text=Hidden', '#disabled']) {
      try { await snap.locate(frame, target, { enabled: true, timeoutMs: 100 }); }
      catch (e) { errors.push(e.message); }
    }
    const narrowed = snap.snapshot(doc, doc.querySelector('#add')).text;
    const next = new Promise(resolve => frame.onload = resolve);
    frame.srcdoc = '<h1>New document</h1>'; await next;
    try { await snap.locate(frame, 'e1', { timeoutMs: 0 }); }
    catch (e) { errors.push(e.message); }
    return { tree, ids, errors, narrowed };
  });
  assert.match(result.tree, /textbox "New todo"/);
  assert.match(result.tree, /button "Nested"/);
  assert.doesNotMatch(result.tree, /Hidden|Secret/);
  assert.deepEqual(result.ids, ['add', 'add', 'add', 'add', 'late']);
  assert.match(result.errors[0], /none visible/);
  assert.match(result.errors[1], /all disabled/);
  assert.match(result.errors[2], /isn't a ref/);
  assert.match(result.narrowed, /button "Add"/);
  console.log('PASS: snapshot, nested controls, labels, refs, text and role locators, delayed elements, hidden and disabled controls, stale refs');
} finally { await browser.close(); }
