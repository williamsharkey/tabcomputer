// Gems you touch are points.
export default function gems(g) {
  const p = g.player;
  if (!p || g.over) return;
  for (const gem of g.touching(p, 'pickup')) {
    g.remove(gem);
    g.state.score += g.tune.gemPoints;
    g.emit('gem');
    g.sfx('gem');
  }
}
