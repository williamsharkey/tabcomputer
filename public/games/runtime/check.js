// tabgame check (docs/GAMESTUDIO.md): a game folder's problems, each named by the
// file and key, before anything runs. `game check` and the play tool print these;
// agents fix them without guessing.
import { checkScore } from './audio.js';

const RIGS = ['follow', 'chase', 'fixed', 'orbit', 'side', 'iso', 'fps'];
const WORDS = ['wasd', 'arrows', 'space', 'shift', 'enter', 'e', 'q', 'f', 'r', 'z', 'x', 'c', 'j', 'k', 'mouse', 'mouse2'];
const SHAPES = ['box', 'sphere', 'cylinder', 'cone', 'capsule', 'plane', 'torus', 'ring'];

/** manifest: game.json; mods: { prefabs, music, style } as loaded; has(rel) → the file exists */
export function checkGame(manifest, mods = {}, has = () => true) {
  const p = [];
  if (!manifest.id || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(manifest.id)) p.push('game.json id: lowercase letters, digits and -');
  if (!manifest.title) p.push('game.json title: missing');
  if (!Array.isArray(manifest.systems) || !manifest.systems.length) p.push('game.json systems: a list of files like "systems/gameplay/move.js"');
  for (const s of manifest.systems ?? []) {
    if (!/^systems\/[a-z]+\/[\w-]+\.js$/.test(s)) p.push(`game.json systems: "${s}" must be systems/<role>/<name>.js`);
    else if (!has(s)) p.push(`game.json systems: ${s} does not exist`);
  }
  const rig = manifest.camera?.rig;
  if (rig && !RIGS.includes(rig)) p.push(`game.json camera.rig: "${rig}" is not one of ${RIGS.join(', ')}`);
  for (const [action, spec] of Object.entries(manifest.inputs ?? {})) {
    for (const w of String(spec).split('|')) if (!WORDS.includes(w.trim().toLowerCase()) && !/^[a-z]$/i.test(w.trim())) p.push(`game.json inputs.${action}: "${w}" is not one of ${WORDS.join(', ')} or a letter`);
  }
  for (const [k, v] of Object.entries(manifest.tunables ?? {})) if (typeof v !== 'number' && typeof v !== 'boolean') p.push(`game.json tunables.${k}: numbers or true/false only`);
  for (const [name, spec] of Object.entries(mods.prefabs ?? {})) {
    if (typeof spec !== 'object' || !spec) { p.push(`prefabs.js ${name}: an object like { shape: 'box', size: [1,1,1], color: 2, tags: ['enemy'] }`); continue; }
    const parts = spec.parts ?? [spec];
    for (const [i, part] of parts.entries()) {
      if (part.shape && !SHAPES.includes(part.shape)) p.push(`prefabs.js ${name}${spec.parts ? `.parts[${i}]` : ''}.shape: "${part.shape}" is not one of ${SHAPES.join(', ')}`);
      if (part.size && (!Array.isArray(part.size) || part.size.some((n) => typeof n !== 'number'))) p.push(`prefabs.js ${name}.size: a list of numbers`);
    }
    if (spec.tags && !Array.isArray(spec.tags)) p.push(`prefabs.js ${name}.tags: a list of strings`);
  }
  const palette = mods.style?.palette;
  if (palette !== undefined) {
    if (!Array.isArray(palette)) p.push('style.json palette: a list of colors like "#5b8c3a"');
    else for (const [i, c] of palette.entries()) if (!/^#[0-9a-f]{6}$/i.test(c)) p.push(`style.json palette[${i}]: "${c}" is not a color like #5b8c3a`);
  }
  if (mods.music) for (const m of checkScore(mods.music)) p.push(`music.js: ${m}`);
  for (const [name, s] of Object.entries(mods.sfx ?? {})) {
    if (typeof s !== 'object' || !s) p.push(`sfx.js ${name}: an object like { freq: 660, slide: 300, shape: 'square', decay: 0.15 }`);
    else if (s.shape && !['square', 'sine', 'saw', 'tri', 'noise'].includes(s.shape)) p.push(`sfx.js ${name}.shape: square, sine, saw, tri or noise`);
  }
  return p;
}
