// Level: a long straight track; the runner faces down it (-z). Everything else scrolls in.
export default function setup(g) {
  g.spawn('track', { key: 'track', pos: [0, 0, -80] });
  g.spawn('player', { key: 'player', pos: [0, 0, 0], rot: [0, Math.PI, 0] });
  g.state.lives = g.tune.lives;
  g.state.speed = g.tune.startSpeed;
}
