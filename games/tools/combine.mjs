#!/usr/bin/env node
// Combine presets into a new game folder (docs/GAMESTUDIO.md "The wall"):
//   node combine.mjs OUT_DIR BASE_DIR OTHER_DIR [OTHER_DIR...]
// Prints the conflicts. Then play it: node play.mjs OUT_DIR

import { loadPreset, writeGame } from './folders.mjs';
import { combine } from '../runtime/combine.js';

const [out, ...dirs] = process.argv.slice(2);
if (!out || dirs.length < 2) { console.error('usage: node combine.mjs OUT_DIR BASE_DIR OTHER_DIR [OTHER_DIR...]'); process.exit(2); }
const games = [];
for (const d of dirs) games.push(await loadPreset(d));
const r = combine(games[0], games.slice(1));
writeGame(out, r.files);
console.log(`${r.manifest.title} → ${out}: ${r.manifest.systems.length} systems`);
for (const c of r.conflicts) console.log(`  conflict: ${c}`);

