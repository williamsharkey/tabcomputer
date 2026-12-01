// Level: three lanes running away from you, a pad for each at the hit line (z = 0).
export default function setup(g) {
  const w = g.tune.laneWidth;
  g.spawn('player', { key: 'player', pos: [0, 0, 0] });
  for (let i = 0; i < 3; i++) {
    g.spawn('lane', { key: `lane-${i}`, pos: [(i - 1) * w, 0, -18] });
    g.spawn('pad', { key: `pad-${i}`, pos: [(i - 1) * w, 0, 0], data: { lane: i } });
  }
}
