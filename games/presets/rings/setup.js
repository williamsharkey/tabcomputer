// Level: the glider over open ground, heading forward (-z). Rings and trees fly in from ahead.
export default function setup(g) {
  g.spawn('ground', { key: 'ground', pos: [0, 0, -100] });
  g.spawn('player', { key: 'player', pos: [0, 4, 0], rot: [0, Math.PI, 0] });
  g.state.time = g.tune.time;
}
