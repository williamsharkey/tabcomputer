// Level: a walled green with bumpers; the cup moves to the next spot after each hole.
export default function setup(g) {
  const { width: w, length: l } = g.tune;
  g.spawn('green', { key: 'green' });
  g.spawn('rail', { key: 'rail-n', pos: [0, 0, -l - 0.25], scale: [2 * w + 1, 1, 0.5] });
  g.spawn('rail', { key: 'rail-s', pos: [0, 0, l + 0.25], scale: [2 * w + 1, 1, 0.5] });
  g.spawn('rail', { key: 'rail-w', pos: [-w - 0.25, 0, 0], scale: [0.5, 1, 2 * l] });
  g.spawn('rail', { key: 'rail-e', pos: [w + 0.25, 0, 0], scale: [0.5, 1, 2 * l] });
  [[3, 5], [-4, -6], [-3, 8], [5, -9], [-6, -2]].forEach(([x, z], i) => g.spawn('bumper', { key: `bumper-${i}`, pos: [x, 0, z] }));
  g.spawn('player', { key: 'player', pos: [0, 0, 11] });
  g.spawn('arrow', { key: 'arrow', pos: [0, 0, 11], rot: [0, Math.PI, 0] });
  g.spawn('cup', { key: 'cup', pos: [0, 0, -10] });
  g.state.holes = [[0, -10], [7, -2], [-7, 3], [6, 11]];
}
