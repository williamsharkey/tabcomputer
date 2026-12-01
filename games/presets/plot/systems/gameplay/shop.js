// Use at the stall buys a pack of seeds. With no seeds left, the stall is where to go (it becomes the goal).
export default function shop(g) {
  const p = g.player, stall = g.first('shop');
  if (!p || !stall || g.over) return;
  if (g.state.seeds === 0 && g.state.gold >= g.tune.seedCost) stall.tags.add('goal'); else stall.tags.delete('goal');
  if (!g.input.pressed('use') || p.pos.dist2d(stall.pos) > g.tune.shopReach) return;
  if (g.state.gold < g.tune.seedCost) return g.sfx('no');
  g.state.gold -= g.tune.seedCost;
  g.state.seeds += g.tune.seedPack;
  g.emit('buy');
  g.sfx('buy');
}
