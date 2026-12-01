// A game folder as data and text, for combine and mutate (docs/GAMESTUDIO.md).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const join = (a, b) => `${a.replace(/\/+$/, '')}/${b}`;
const abs = (p) => (p.startsWith('/') ? p : join(globalThis.process.cwd(), p));
const url = (p) => new URL(`file://${encodeURI(p)}`).href;

/** { manifest, prefabs, sfx, music, style, files: { 'setup.js', 'systems/...': text } } */
export async function loadPreset(dir) {
  dir = abs(dir).replace(/\/+$/, '');
  const manifest = JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8'));
  const mod = async (rel) => (existsSync(join(dir, rel)) ? (await import(`${url(join(dir, rel))}?c=${Date.now()}`)).default : undefined);
  const files = {};
  for (const rel of ['setup.js', ...(manifest.systems ?? [])]) if (existsSync(join(dir, rel))) files[rel] = readFileSync(join(dir, rel), 'utf8');
  return {
    dir, manifest, files,
    prefabs: (await mod('prefabs.js')) ?? {},
    sfx: (await mod('sfx.js')) ?? {},
    music: await mod('music.js'),
    style: existsSync(join(dir, 'style.json')) ? JSON.parse(readFileSync(join(dir, 'style.json'), 'utf8')) : {},
  };
}

export function writeGame(dir, files) {
  dir = abs(dir);
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(p.slice(0, p.lastIndexOf('/')), { recursive: true });
    writeFileSync(p, text);
  }
}
