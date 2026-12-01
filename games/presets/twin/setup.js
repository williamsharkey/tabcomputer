// Level: a square arena with four pillars.
export default function setup(g) {
  g.spawn('floor', { key: 'floor' });
  g.spawn('player', { key: 'player', pos: [0, 0, 0] });
  [[-7, -7], [7, -7], [-7, 7], [7, 7]].forEach(([x, z], i) => g.spawn('pillar', { key: `pillar-${i}`, pos: [x, 0, z] }));
  g.state.hp = g.tune.hp;
}
