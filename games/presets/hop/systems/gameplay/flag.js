// Touching the flag wins.
export default function flag(g) {
  const p = g.player;
  if (!p || g.over || !g.touching(p, 'flag').length) return;
  g.state.score += g.tune.flagPoints;
  g.sfx('win');
  g.end('you made it');
}
