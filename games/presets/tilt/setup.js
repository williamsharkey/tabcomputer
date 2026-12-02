// Level: an S-shaped maze. Walls are [x, z, width, depth]; gems are a trail (and checkpoints) through it.
const WALLS = [[-2.5, 3.5, 15, 1], [2.5, -3.5, 15, 1], [0, 10.5, 22, 1], [0, -10.5, 22, 1], [-10.5, 0, 1, 20], [10.5, 0, 1, 20]];
const HOLES = [[-2, 4.8], [3, 9.2], [0, 2.2], [-4.5, -2.3], [2, -9.2], [6, -5]];
const GEMS = [[-4, 7], [-1, 7], [2, 7], [5, 7], [7.5, 5], [7.5, 2], [5, 0], [2, 0], [-1, 0], [-4, 0], [-7.5, -2], [-7.5, -5], [-5, -7], [-2, -7], [1, -7], [4, -7]];

export default function setup(g) {
  g.spawn('board', { key: 'board' });
  WALLS.forEach(([x, z, w, d], i) => g.spawn('ridge', { key: `wall-${i}`, pos: [x, 0, z], scale: [w, 1, d] }));
  HOLES.forEach(([x, z], i) => g.spawn('hole', { key: `hole-${i}`, pos: [x, 0, z] }));
  GEMS.forEach(([x, z], i) => g.spawn('crystal', { key: `gem-${i}`, pos: [x, 0, z] }));
  g.spawn('finish', { key: 'finish', pos: [7.5, 0, -7.5] });
  g.spawn('player', { key: 'player', pos: [-7, 0, 7] });
  g.state.lives = g.tune.lives;
}
