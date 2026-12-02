// Press build to put a tower where you stand, if you have the gold.
export default function build(g) {
  const p = g.player;
  if (!p || g.over || !g.input.pressed('build')) return;
  if (g.state.gold < g.tune.towerCost || g.nearest(p, 'tower', g.tune.towerGap)) return g.sfx('no');
  g.state.gold -= g.tune.towerCost;
  g.spawn('tower', { pos: [p.pos.x, 0, p.pos.z] });
  const pad = g.nearest(p, 'site', g.tune.towerGap);
  if (pad) g.remove(pad);
  g.emit('build');
  g.sfx('build');
}
