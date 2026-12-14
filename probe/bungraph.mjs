// bungraph.mjs FILE NAME: a compiled Bun executable's module graph (port of tabcomputer's
// src/claude-vm/bun-graph.ts), summarized: what --vm-style extraction would get
import fs from 'node:fs';
const [file, label] = process.argv.slice(2);
const b = fs.readFileSync(file);
const u16 = (o) => b.readUInt16LE(o), u32 = (o) => b.readUInt32LE(o), u64 = (o) => Number(b.readBigUInt64LE(o));
const shoff = u64(0x28), shentsize = u16(0x3a), shnum = u16(0x3c), shstrndx = u16(0x3e);
const sh = (i) => shoff + i * shentsize;
const strOff = u64(sh(shstrndx) + 0x18);
let sec = null;
for (let i = 0; i < shnum; i++) {
  const n = u32(sh(i)); const name = b.toString('latin1', strOff + n, strOff + n + 5);
  if (name === '.bun\0') sec = [u64(sh(i) + 0x18), u64(sh(i) + 0x20)];
}
if (!sec) { console.log(`### ${label}: no .bun section`); process.exit(0); }
const base = sec[0] + 8, payloadLen = u64(sec[0]), end = base + payloadLen;
const tail = b.subarray(end - 48, end);
if (tail.toString('latin1', 32) !== '\n---- Bun! ----\n') { console.log(`### ${label}: no trailer`); process.exit(0); }
const modOff = tail.readUInt32LE(8), modLen = tail.readUInt32LE(12), entryId = tail.readUInt32LE(16);
let mods = null, recSize = 0;
for (const size of [60, 52, 44, 36]) {
  if (modLen % size) continue;
  const count = modLen / size, t = base + modOff;
  const ptr = (i, k) => [b.readUInt32LE(t + i * size + 8 * k), b.readUInt32LE(t + i * size + 8 * k + 4)];
  const names = [];
  let ok = true;
  for (let i = 0; ok && i < count; i++) {
    const [o, l] = ptr(i, 0); if (o + l > payloadLen) { ok = false; break; }
    const nm = b.toString('utf8', base + o, base + o + l); ok = nm.startsWith('/$bunfs/') || /^B:[\\/]~BUN/.test(nm); names.push(nm);
  }
  if (!ok) continue;
  recSize = size;
  mods = names.map((name, i) => {
    const f = t + i * size + size - 4; const [co, cl] = ptr(i, 1); const [, bl] = size >= 36 ? ptr(i, 3) : [0, 0];
    return { name, src: b.subarray(base + co, base + co + cl), bytecode: bl, encoding: b[f], loader: b[f + 1], format: b[f + 2] };
  });
  break;
}
if (!mods) { console.log(`### ${label}: unknown record layout (modLen ${modLen})`); process.exit(0); }
const LOADER = { 1: 'js', 2: 'jsx', 3: 'ts', 4: 'tsx', 5: 'file', 6: 'json', 7: 'toml', 8: 'wasm', 9: 'napi', 10: 'napi', 13: 'text', 16: 'sqlite' };
const by = {}; let js = 0, jsBytes = 0, bc = 0, bcOnly = 0;
for (const m of mods) {
  const k = LOADER[m.loader] || `loader${m.loader}`; by[k] = by[k] || { n: 0, bytes: 0 }; by[k].n++; by[k].bytes += m.src.length;
  if (m.loader === 1 || m.loader === 3) { js++; jsBytes += m.src.length; if (m.bytecode) bc++; if (m.bytecode && m.src.length < 64) bcOnly++; }
}
const text = mods.filter((m) => m.loader === 1 || m.loader === 3).map((m) => m.src.toString('utf8')).join('\n');
const count = (re) => { const c = {}; for (const x of text.matchAll(re)) c[x[1]] = (c[x[1]] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]); };
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
console.log(`### ${label}`);
console.log(`record ${recSize} B, ${mods.length} modules, entry ${mods[entryId]?.name}`);
console.log(`by loader: ${Object.entries(by).map(([k, v]) => `${k} ${v.n} (${mb(v.bytes)})`).join(', ')}`);
console.log(`JS modules ${js}, source ${mb(jsBytes)}; with bytecode ${bc}; bytecode-only (no source) ${bcOnly}`);
console.log(`Bun APIs: ${count(/\bBun\.([A-Za-z]+)/g).slice(0, 30).map(([k, v]) => `${k}:${v}`).join(' ')}`);
console.log(`bun: imports: ${count(/["'](bun:[a-z_]+|bun)["']/g).map(([k, v]) => `${k}:${v}`).join(' ')}`);
console.log(`native addons embedded: ${mods.filter((m) => m.loader === 9 || m.loader === 10 || m.name.endsWith('.node')).map((m) => m.name.replace(/^\/\$bunfs\/root\//, '') + ' ' + mb(m.src.length)).join(', ') || 'none'}`);
console.log(`wasm embedded: ${mods.filter((m) => m.name.endsWith('.wasm')).map((m) => m.name.replace(/^\/\$bunfs\/root\//, '') + ' ' + mb(m.src.length)).join(', ') || 'none'}`);
console.log(`biggest: ${mods.slice().sort((a, b) => b.src.length - a.src.length).slice(0, 6).map((m) => m.name.replace(/^\/\$bunfs\/root\//, '') + ' ' + mb(m.src.length)).join(', ')}`);
console.log(`node builtins required: ${count(/(?:require\(|from\s*)["']node:([a-z_/]+)["']/g).map(([k]) => k).join(' ')}`);
console.log(`worker_threads: ${(text.match(/new Worker\(/g) || []).length}, child_process spawn: ${(text.match(/\bspawn\(/g) || []).length}, process.binding: ${(text.match(/process\.binding/g) || []).length}`);
console.log('');
