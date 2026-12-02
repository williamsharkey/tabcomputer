// Use on a grown crop picks it: gold, a point, and the soil is free again.
export default function harvest(g) {
  const p = g.player;
  if (!p || g.over || !g.input.pressed('use')) return;
  const crop = g.near(p, 'crop', g.tune.reach).find((c) => c.has('pickup'));
  if (!crop) return;
  g.remove(crop);
  g.nearest(crop, 'soil', 0.1)?.tags.add('target');
  g.state.gold += g.tune.cropPrice;
  g.state.score += 1;
  g.emit('harvest');
  g.sfx('harvest');
}
