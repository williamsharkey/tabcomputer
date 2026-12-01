// Level: a field with rocky patches of stone; some cells hold ore. The layout comes from a fixed formula, so it is the same every time.
export default function setup(g) {
  const f = g.tune.field;
  g.spawn('grass', { key: 'grass' });
  g.spawn('player', { key: 'player', pos: [0, 0, 0] });
  for (let x = -f; x <= f; x++) {
    for (let z = -f; z <= f; z++) {
      if (Math.abs(x) + Math.abs(z) < 3) continue;
      const n = (x * 7 + z * 13 + x * z * 3) % 11;
      const kind = n === 0 ? 'ore' : Math.abs(n) < 5 ? 'stone' : null;
      if (kind) g.spawn(kind, { key: `${kind}-${x}-${z}`, pos: [x, 0, z], data: { level: 0 } });
    }
  }
  g.state.stone = g.tune.startStone;
}
