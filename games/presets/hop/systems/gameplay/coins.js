// Coins you touch are collected.
export default function coins(g) {
  const p = g.player;
  if (!p || g.over) return;
  for (const c of g.touching(p, 'pickup')) {
    g.remove(c);
    g.state.coins += 1;
    g.state.score += g.tune.coinPoints;
    g.emit('coin');
    g.sfx('coin');
  }
}
