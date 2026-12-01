// Place: put a stone from your pack on the cell in front of you (stacking up to maxStack high).
export default function place(g) {
  const p = g.player;
  if (!p || g.over || !g.input.pressed('place') || g.state.stone < 1) return;
  const x = Math.round(p.pos.x + Math.sin(p.rot.y) * g.tune.reach), z = Math.round(p.pos.z + Math.cos(p.rot.y) * g.tune.reach);
  if (Math.abs(p.pos.x - x) < 0.5 + p.radius && Math.abs(p.pos.z - z) < 0.5 + p.radius) return;
  const level = g.all('block').filter((b) => b.pos.x === x && b.pos.z === z).length;
  if (level >= g.tune.maxStack) return;
  g.spawn('stone', { pos: [x, level, z], data: { level } });
  g.state.stone -= 1;
  g.sfx('place');
  g.emit('place');
}
