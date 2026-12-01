// `game info`: a game folder in about 20 lines, so an agent reads only the files it will change
// (tabcomputer's `game info` and games/tools/bin/game use this, with the same words).
//   game: a loaded Game (setup has run); read(rel) → the file's text or null; files: other files in the folder
const num = (v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v);
const pairs = (o = {}) => Object.entries(o).map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : num(v)}`).join(' · ') || '-';
const WORD = { wasd: 'WASD', arrows: 'arrows', space: 'Space', shift: 'Shift', enter: 'Enter', mouse: 'click', mouse2: 'right-click' };
const keys = (spec) => String(spec).split('|').map((w) => WORD[w.trim().toLowerCase()] ?? w.trim().toUpperCase()).join('/');

/** The first comment line of a file: what the file says it does */
const said = (text) => (text ?? '').split('\n').map((l) => l.trim()).find((l) => l.startsWith('//'))?.replace(/^\/\/\s*/, '').slice(0, 100) ?? '';

export async function gameInfo(game, read, files = []) {
  const m = game.manifest;
  const out = [];
  out.push(`${m.title ?? m.id}: ${m.goal ?? '(no goal in game.json)'}${m.combined ? `  [combined from ${[m.combined.base, ...(m.combined.from ?? [])].join(' + ')}${m.combined.conflicts?.length ? `; conflicts: ${m.combined.conflicts.length}` : ''}]` : ''}`);
  out.push(`inputs: ${Object.entries(m.inputs ?? {}).map(([a, s]) => `${a} = ${keys(s)}`).join(', ') || 'none'}   (shown as a keys card and as touch controls)`);
  out.push(`bot: ${game.botFn ? 'bot.js' : m.bot ?? 'auto'}   camera: ${m.camera?.rig ?? 'follow'}${m.camera?.height ? ` height ${m.camera.height}` : ''}${m.camera?.distance ? ` distance ${m.camera.distance}` : ''}`);
  out.push(`tunables: ${pairs(m.tunables)}`);
  out.push(`state: ${pairs(m.state)}`);
  if (Object.keys(game.saved ?? {}).length) out.push(`saved: ${pairs(game.saved)}`);
  out.push('systems, in the order they run:');
  for (const rel of m.systems ?? []) out.push(`  ${rel.replace(/^systems\//, '')}  ${said(await read(rel))}`);
  const tagsOf = (p) => (p.tags ?? []).filter((t) => t !== p).join(',');
  out.push(`prefabs: ${Object.entries(game.prefabs).map(([k, p]) => `${k}${tagsOf(p) ? `[${tagsOf(p)}]` : ''}`).join(' ')}`);
  const counts = {};
  for (const e of game.world.entities.values()) counts[e.prefab] = (counts[e.prefab] ?? 0) + 1;
  out.push(`level (setup.js): ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(' · ') || 'empty'}`);
  const score = game.audio.score;
  let mood = '';
  try { mood = JSON.parse((await read('style.json')) ?? '{}').mood ?? ''; } catch { /* a bad style.json: game test says so */ }
  out.push(`sounds: ${Object.keys(game.audio.sfx ?? {}).join(', ') || 'none'}   music: ${score ? `${score.bpm} bpm, ${score.tracks?.length ?? 0} tracks` : 'none'}   style: ${game.palette.length} colors${mood ? `, "${mood}"` : ''}`);
  const extra = files.filter((f) => /^(PROMPT\.md|bot\.js|signals\.json)$/.test(f));
  if (extra.length) out.push(`also: ${extra.join(', ')}`);
  return out.join('\n');
}
