// Hold an arrow key to shoot that way; space shoots where you face.
export default function fire(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  g.state.fireClock = (g.state.fireClock ?? 0) + dt;
  const aim = g.moveDir('aim');
  const shooting = aim.x || aim.z || g.input.held('fire');
  if (!shooting || g.state.fireClock < g.tune.fireEvery) return;
  g.state.fireClock = 0;
  const v = g.tune.bulletSpeed;
  g.spawn('bullet', { pos: p.pos.toArray(), vel: [Math.sin(p.rot.y) * v, 0, Math.cos(p.rot.y) * v] });
  g.emit('shot');
  g.sfx('shoot');
}
