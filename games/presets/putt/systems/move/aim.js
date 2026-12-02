// The arrow sits on the ball and turns toward the way the move keys point.
export default function aim(g, dt) {
  const p = g.player, arrow = g.first('arrow');
  if (!p || !arrow) return;
  arrow.pos.copy(p.pos);
  const dir = g.moveDir();
  if (g.over || !(dir.x || dir.z)) return;
  const want = Math.atan2(dir.x, dir.z);
  let turn = want - arrow.rot.y;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  arrow.rot.y += Math.max(-1, Math.min(1, turn)) * g.tune.turnSpeed * dt;
  p.data.aim = arrow.rot.y; // the ball's aim, for any rule (and the studio's checks) to read
}
