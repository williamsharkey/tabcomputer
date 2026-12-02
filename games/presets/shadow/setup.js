// Level: walls ([x, z, width, depth]) for cover, guards with patrol routes, gems, and the exit at the far end.
const WALLS = [[-6, 6, 6, 1], [5, 6, 6, 1], [0, 1, 1, 5], [-8, -3, 5, 1], [8, -3, 5, 1], [-2, -8, 6, 1], [6, -9, 1, 4]];
const GUARDS = [[[-10, 3], [10, 3]], [[10, -6], [-10, -6]], [[-4, -11], [-4, -5], [3, -5], [3, -11]]];
const GEMS = [[-11, 9], [11, 9], [-3, 3], [11, -10], [-11, -10]];

export default function setup(g) {
  g.spawn('floor', { key: 'floor' });
  WALLS.forEach(([x, z, w, d], i) => g.spawn('cover', { key: `wall-${i}`, pos: [x, 0, z], scale: [w, 1, d] }));
  GUARDS.forEach((route, i) => g.spawn('guard', { key: `guard-${i}`, pos: [route[0][0], 0, route[0][1]], data: { route, leg: 1 } }));
  GEMS.forEach(([x, z], i) => g.spawn('jewel', { key: `gem-${i}`, pos: [x, 0, z] }));
  g.spawn('hatch', { key: 'exit', pos: [0, 0, -12] });
  g.spawn('player', { key: 'player', pos: [0, 0, 12], rot: [0, Math.PI, 0] });
}
