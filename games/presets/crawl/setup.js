// Level: one letter per cell. # wall, D door, k key, $ gold coin, P start, X exit.
const MAP = [
  '##########',
  '#P..#..$.#',
  '#$#.#.##.#',
  '#.#k#k.#$#',
  '#.###D##.#',
  '#$.......#',
  '######D###',
  '#X..$....#',
  '##########',
];
const PREFAB = { '#': 'wall', D: 'door', k: 'key', $: 'gold', P: 'player', X: 'exit' };

export default function setup(g) {
  const c = g.tune.cell;
  g.spawn('floor', { key: 'floor', pos: [9, 0, 8] });
  MAP.forEach((row, z) => [...row].forEach((ch, x) => {
    if (PREFAB[ch]) g.spawn(PREFAB[ch], { key: `${PREFAB[ch]}-${x}-${z}`, pos: [x * c, 0, z * c] });
  }));
}
