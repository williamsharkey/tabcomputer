// While the ball is still: hold swing to charge, let go to hit it the way the arrow points. With another game's player, a ball waits on the tee: stand by it and the arrow points from you through it.
export default function swing(g, dt) {
  const p = g.player, arrow = g.first('arrow');
  if (!p || !arrow || g.over) return;
  let ball = g.first('golfball');
  if (!ball) ball = g.spawn('golfball', { pos: g.state.tee });
  if (ball !== p) {
    // Putt's own aim (move/aim.js) turns the arrow; here the arrow rides the ball and you aim by where you stand
    arrow.pos.copy(ball.pos);
    const d = ball.pos.clone().sub(p.pos); d.y = 0;
    if (d.len() > g.tune.hitReach) return;
    if (d.len() > 0.01) arrow.rot.y = Math.atan2(d.x, d.z);
  }
  if (ball.vel.len() > 0.05) return;
  const t = g.tune;
  if (g.input.held('swing')) { g.state.power = Math.min(t.maxPower, Math.max(t.minPower, g.state.power + t.chargeRate * dt)); arrow.scale.set(1, 1, g.state.power / t.minPower); return; }
  if (!g.state.power) return;
  ball.vel.set(Math.sin(arrow.rot.y) * g.state.power, 0, Math.cos(arrow.rot.y) * g.state.power);
  g.state.power = 0;
  g.state.strokes += 1;
  arrow.scale.set(1, 1, 1);
  g.emit('stroke');
  g.sfx('hit');
}
