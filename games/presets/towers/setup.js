// Level: the creeps' path (waypoints in order) ending at the base, and suggested tower pads.
const PATH = [[-18, -12], [-12, -12], [-12, 4], [-2, 4], [-2, -8], [8, -8], [8, 8], [16, 8]];
const PADS = [[-9, -9], [-9, 1], [1, 1], [1, -5], [5, -5], [11, 5], [-15, -9], [5, 11]];

export default function setup(g) {
  g.spawn('ground', { key: 'ground' });
  PATH.forEach(([x, z], i) => g.spawn('waypoint', { key: `waypoint-${i}`, pos: [x, 0, z], data: { index: i } }));
  const [bx, bz] = PATH[PATH.length - 1];
  g.spawn('base', { key: 'base', pos: [bx + 2, 0, bz] });
  PADS.forEach(([x, z], i) => g.spawn('site', { key: `pad-${i}`, pos: [x, 0, z] }));
  g.spawn('player', { key: 'player', pos: [-6, 0, 0] });
  g.state.gold = g.tune.startGold;
  g.state.base = g.tune.baseHp;
}
