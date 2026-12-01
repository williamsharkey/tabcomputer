// While the ball is still: hold swing to charge, let go to hit it the way the arrow points.
export default function swing(g, dt) {
  const p = g.player, arrow = g.first('arrow');
  if (!p || !arrow || g.over || p.vel.len() > 0.05) return;
  const t = g.tune;
  if (g.input.held('swing')) { g.state.power = Math.min(t.maxPower, Math.max(t.minPower, g.state.power + t.chargeRate * dt)); arrow.scale.set(1, 1, g.state.power / t.minPower); return; }
  if (!g.state.power) return;
  p.vel.set(Math.sin(arrow.rot.y) * g.state.power, 0, Math.cos(arrow.rot.y) * g.state.power);
  g.state.power = 0;
  g.state.strokes += 1;
  arrow.scale.set(1, 1, 1);
  g.emit('stroke');
  g.sfx('hit');
}
