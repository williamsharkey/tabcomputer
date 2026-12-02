// Rolling into the goal wins.
export default function finish(g) {
  const p = g.player;
  if (!p || g.over || !g.touching(p, 'finish').length) return;
  g.state.score += g.tune.goalPoints;
  g.sfx('win');
  g.end('made it');
}
