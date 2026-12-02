// Gems the player touches are collected: a point each, and a little health.
export default function collect(g) {
  const p = g.player;
  if (!p) return;
  for (const gem of g.touching(p, 'gem')) {
    g.remove(gem);
    g.state.score += 1;
    g.state.hp = Math.min(g.tune.maxHp, g.state.hp + g.tune.gemHeal);
    g.emit('gem');
    g.sfx('gem');
  }
}
