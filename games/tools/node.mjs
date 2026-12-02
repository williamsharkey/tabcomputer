// Headless tabgame in Node (docs/GAMESTUDIO.md "Testing"): open a game folder with
// linkedom for the HUD and a recording WebGL2 context for three.js, then run it
// with a bot, step it, hot-update files and read its stats. Tests, the skill
// evals and agents (through play.mjs) all use this.
import * as nodeModule from 'node:module';
const { register, registerHooks } = nodeModule;
import { readFile, access } from 'node:fs/promises';
// No node:path or node:url: tabcomputer's vitest config swaps those for browser polyfills
const join = (a, b) => `${a.replace(/\/+$/, '')}/${b.replace(/^\.?\//, '')}`;
const resolvePath = (p) => (p.startsWith('/') ? p : join(globalThis.process.cwd(), p)).replace(/\/+$/, '');
const pathToFileURL = (p) => new URL(`file://${encodeURI(p).replace(/\?/g, '%3F').replace(/#/g, '%23')}`);

const runtimeUrl = new URL('../runtime/index.js', import.meta.url).href;
// vitest's module runner has no import.meta.resolve, and needs no hooks: it resolves bare names itself
let threeUrl = null;
try { threeUrl = import.meta.resolve('three'); } catch { /* under vitest */ }
let hooked = false;
function hook() {
  if (hooked || !threeUrl) return;
  hooked = true;
  const map = { tabgame: runtimeUrl, three: threeUrl };
  // Node 22.15+: in-thread hooks; older: the off-thread loader in hooks.mjs
  if (typeof registerHooks === 'function') registerHooks({ resolve: (spec, ctx, next) => (map[spec] ? { url: map[spec], shortCircuit: true } : next(spec, ctx)) });
  else register(new URL('./hooks.mjs', import.meta.url), { data: map });
}

/** linkedom: from the nearest node_modules, else tabcomputer's test suite's copy. */
async function linkedom() {
  try { return await import('linkedom'); } catch {}
  return import(new URL('../../tests/node_modules/linkedom/esm/index.js', import.meta.url).href);
}

/** Open the game in `dir`. opts: { render: true, seed: 1, intervals, send(channel, line) } */
let opens = 0;

export async function openGame(dir, opts = {}) {
  hook();
  dir = resolvePath(dir);
  const { loadGame, View, checkGame } = await import(runtimeUrl);
  const { parseHTML } = await linkedom();
  const { document } = parseHTML('<!doctype html><html><body><div id="game"></div></body></html>');
  const root = document.getElementById('game');
  let view = null, gl = null;
  if (opts.render !== false) {
    const THREE = threeUrl ? await import(threeUrl) : await import('three');
    const { fakeCanvas } = await import('./fake-gl.js');
    const fc = fakeCanvas(640, 360);
    gl = fc.gl;
    const renderer = new THREE.WebGLRenderer({ canvas: fc.canvas, context: fc.gl, antialias: false });
    renderer.setSize(640, 360, false);
    view = new View({ renderer, aspect: 640 / 360 });
  }
  const signals = [];
  const opened = ++opens;
  const io = {
    read: (rel) => readFile(join(dir, rel), 'utf8'),
    // a fresh module for every open: Node caches by URL, and a folder edited between two opens
    // (an agent's next turn) must not get the first open's code
    load: (rel, v) => import(`${pathToFileURL(join(dir, rel)).href}?v=${v}&o=${opened}`),
  };
  const has = async (rel) => { try { await access(join(dir, rel)); return true; } catch { return false; } };
  const loaded = await loadGame(io, {
    view, document, hudParent: root, seed: opts.seed ?? 1, intervals: opts.intervals, store: opts.store,
    send: (ch, line) => { signals.push([ch, line]); opts.send?.(ch, line); },
  });
  const files = new Map();
  for (const rel of loaded.manifest.systems ?? []) files.set(rel, await has(rel));
  const problems = checkGame(loaded.game.manifest, {
    prefabs: loaded.game.prefabs, music: loaded.game.audio.score, style: { palette: loaded.game.palette }, sfx: loaded.game.audio.sfx,
  }, (rel) => files.get(rel) ?? true);
  return { ...loaded, dir, document, root, gl, signals, problems, hud: () => root.textContent };
}

/** Run a game for `seconds` with a bot; the stats, plus render counts and signals. */
export async function playGame(dir, { seconds = 20, bot = null, botOpts = {}, seed = 1, render = true } = {}) {
  const { botFor, defaultBot } = await import(runtimeUrl);
  const g = await openGame(dir, { seed, render });
  // game.json `bot`: the bot that plays this game well ("seek:sheep"), unless one is asked for
  // no bot named: the game's own (bot.js, else game.json `bot`, else auto)
  if (bot && String(bot).includes(':')) { const [name, tag] = String(bot).split(':'); bot = name; botOpts = { ...botOpts, tag }; }
  const player = bot ? botFor(bot, botOpts) : defaultBot(g.game);
  const look = g.game.firstLook();
  const t0 = performance.now();
  const stats = g.game.run(seconds, player);
  const ms = performance.now() - t0;
  return {
    ...stats,
    problems: g.problems,
    hud: g.hud(),
    draws: g.gl ? g.gl.recording.draws : null,
    programs: g.gl ? g.gl.recording.programs : null,
    simSpeed: Math.round((seconds * 1000) / Math.max(ms, 0.001)),
    signals: g.signals.map(([c, l]) => `${c}: ${l}`).slice(-20),
    look,
  };
}
