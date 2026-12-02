// Level: one letter per cell. # shelf, c crate, o spot, P player. Each mover remembers its home for R.
const MAP = [
  '##########',
  '#..o.....#',
  '#....c.o.#',
  '#..c..#..#',
  '#........#',
  '#..P..c.o#',
  '##########',
];
const PREFAB = { '#': 'shelf', c: 'crate', o: 'spot', P: 'player' };

export default function setup(g) {
  g.spawn('floor', { key: 'floor', pos: [4.5, 0, 3] });
  MAP.forEach((row, z) => [...row].forEach((ch, x) => {
    if (PREFAB[ch]) g.spawn(PREFAB[ch], { key: `${PREFAB[ch]}-${x}-${z}`, pos: [x, 0, z], data: { home: [x, z] } });
  }));
}
