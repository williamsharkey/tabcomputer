// Step onto the exit to win.
export default function exit(g) {
  const p = g.player;
  if (!p || g.over || !g.touching(p, 'exit').length) return;
  g.state.score += g.tune.exitPoints;
  g.sfx('win');
  g.end('escaped');
}
