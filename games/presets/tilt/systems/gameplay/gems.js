// Gems you roll over are points, and the spot becomes your checkpoint.
export default function gems(g) {
  const p = g.player;
  if (!p || g.over) return;
  for (const gem of g.touching(p, 'crystal')) {
    g.remove(gem);
    g.state.score += g.tune.gemPoints;
    g.state.checkpoint = gem.pos.toArray();
    g.emit('gem');
    g.sfx('gem');
  }
}
