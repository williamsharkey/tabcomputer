// Level: platforms [x, height, width] left to right, coins above them, the flag at the end.
export default function setup(g) {
  g.spawn('ground', { key: 'ground', pos: [30, 0, 0] });
  g.spawn('player', { key: 'player', pos: [0, 0, 0], rot: [0, 1.57, 0] });
  const platforms = [[6, 1.5, 4], [12, 3, 4], [18, 1.5, 3], [24, 3, 4], [31, 1.5, 4], [38, 3, 4], [45, 1.5, 5]];
  platforms.forEach(([x, y, w], i) => {
    g.spawn('platform', { key: `platform-${i}`, pos: [x, y, 0], scale: [w, 1, 1] });
    g.spawn('coin', { key: `coin-${i}`, pos: [x, y, 0] });
  });
  [9, 21, 28, 35].forEach((x, i) => g.spawn('spikes', { key: `spikes-${i}`, pos: [x, 0, 0] }));
  g.spawn('flag', { key: 'flag', pos: [46, 1.5, 0] });
  g.state.lives = g.tune.lives;
}
