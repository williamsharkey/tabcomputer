// sea.mjs FILE NAME: a Node single executable application's blob (magic 0x143da20): its main
// script and assets, i.e. whether the JS could run on tabcomputer's node without the binary
import fs from 'node:fs';
const [file, label] = process.argv.slice(2);
const b = fs.readFileSync(file);
const magic = Buffer.from([0x20, 0xda, 0x43, 0x01]);
console.log(`### ${label}`);
let at = -1, found = 0;
for (let i = b.indexOf(magic); i >= 0; i = b.indexOf(magic, i + 1)) {
  found++;
  // flags, then length-prefixed strings (u64 length): code path (Node >= 22), main code
  const flags = b.readUInt32LE(i + 4);
  let p = i + 8; const str = () => { const n = Number(b.readBigUInt64LE(p)); if (n > b.length - p) throw 0; const s = b.subarray(p + 8, p + 8 + n); p += 8 + n; return s; };
  try {
    const first = str(); const second = str();
    const [codePath, main] = second.length > first.length ? [first, second] : [Buffer.alloc(0), first];
    if (main.length < 1000) continue;
    at = i;
    console.log(`blob at ${i}, flags 0x${flags.toString(16)} (snapshot ${!!(flags & 1)}, codeCache ${!!(flags & 4)}, assets ${!!(flags & 8)})`);
    console.log(`code path: ${codePath.toString('utf8').slice(0, 120)}`);
    const text = main.toString('utf8');
    console.log(`main script ${(main.length / 1048576).toFixed(1)} MB; starts: ${JSON.stringify(text.slice(0, 160))}`);
    const req = {}; for (const m of text.matchAll(/require\(["']([^"']+)["']\)/g)) req[m[1]] = (req[m[1]] || 0) + 1;
    console.log(`requires (top): ${Object.entries(req).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k]) => k).join(' ')}`);
    console.log(`.node mentions: ${[...new Set([...text.matchAll(/([\w@/.-]+\.node)\b/g)].map((m) => m[1]))].slice(0, 20).join(' ')}`);
    console.log(`embedded asset names (sea.getAsset): ${[...new Set([...text.matchAll(/getAsset(?:AsBlob|Raw)?\(["']([^"']+)/g)].map((m) => m[1]))].slice(0, 20).join(' ')}`);
    break;
  } catch { /* not a blob here */ }
}
if (at < 0) console.log(`no parsable SEA blob (magic found ${found}x)`);
console.log('');
