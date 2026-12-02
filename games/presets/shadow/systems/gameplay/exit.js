// Reaching the exit wins.
export default function exit(g) {
  const p = g.player;
  if (!p || g.over || !g.touching(p, 'hatch').length) return;
  g.state.score += g.tune.exitPoints;
  g.sfx('win');
  g.end(g.state.alarm > 0 ? 'escaped' : 'escaped unseen');
}
