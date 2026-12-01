// The move keys push you (you slide, there's little grip); dash bursts you forward.
export default function skate(g, dt) {
  const p = g.player;
  if (!p || p.data.falling) return;
  const dir = g.over ? g.vec(0, 0, 0) : g.moveDir();
  p.vel.add(dir, g.tune.accel * dt);
  p.vel.scale(Math.max(0, 1 - g.tune.friction * dt));
  if (dir.x || dir.z) p.rot.y = Math.atan2(dir.x, dir.z);
  p.data.dashClock = (p.data.dashClock ?? 0) + dt;
  if (g.over || !g.input.pressed('dash') || p.data.dashClock < g.tune.dashEvery) return;
  p.data.dashClock = 0;
  p.vel.set(Math.sin(p.rot.y) * g.tune.dashSpeed, 0, Math.cos(p.rot.y) * g.tune.dashSpeed);
  g.sfx('dash');
}
