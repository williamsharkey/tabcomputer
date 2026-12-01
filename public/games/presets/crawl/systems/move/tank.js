// Left/right turns you; up/down walks forward and back.
export default function tank(g, dt) {
  const p = g.player;
  if (!p) return;
  if (g.over) { p.vel.set(0, 0, 0); return; }
  const ax = g.input.axis('move');
  p.rot.y -= ax.x * g.tune.turnSpeed * dt;
  const v = ax.y * g.tune.walkSpeed;
  p.vel.set(Math.sin(p.rot.y) * v, 0, Math.cos(p.rot.y) * v);
}
