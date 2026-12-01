// Level: the first slab on the ground and the sliding block just above it.
export default function setup(g) {
  const s = g.tune.size;
  g.spawn('ground', { key: 'ground' });
  g.spawn('slab', { key: 'base', pos: [0, 0, 0], scale: [s, 1, s] });
  g.spawn('player', { key: 'player', pos: [-g.tune.reach, g.tune.layer, 0], scale: [s, 1, s], data: { axis: 'x', dir: 1 } });
  g.state.top = { x: 0, z: 0, w: s, d: s };
}
