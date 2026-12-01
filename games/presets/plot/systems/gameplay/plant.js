// Use on empty soil plants a seed there.
export default function plant(g) {
  const p = g.player;
  if (!p || g.over || !g.input.pressed('use') || g.state.seeds < 1) return;
  const soil = g.nearest(p, 'soil', g.tune.reach);
  if (!soil || !soil.has('target')) return;
  soil.tags.delete('target');
  g.spawn('crop', { pos: soil.pos.toArray(), scale: 0.2 });
  g.state.seeds -= 1;
  g.emit('plant');
  g.sfx('plant');
}
