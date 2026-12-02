// Up speeds up, down brakes, left/right turn. Shift drifts: sharper turns, the kart slides.
export default function steer(g, dt) {
  const p = g.player;
  if (!p) return;
  const t = g.tune, d = p.data;
  const ax = g.over ? { x: 0, y: 0 } : g.input.axis('move');
  if (ax.y > 0) d.speed += ax.y * t.accel * dt;
  else if (ax.y < 0) d.speed += ax.y * t.brake * dt;
  d.speed -= Math.sign(d.speed) * Math.min(Math.abs(d.speed), t.friction * dt);
  // top speed: a boost sets p.data.boost (1.5 = half as fast again) and this cap follows it; a boost that only adds speed is clipped here
  const top = t.maxSpeed * (d.boost ?? 1);
  if (d.boost > 1) d.speed += (top - d.speed) * Math.min(1, 3 * dt);
  d.speed = Math.max(-t.maxSpeed / 3, Math.min(top, d.speed));
  const drifting = g.input.held('drift') && Math.abs(d.speed) > 3;
  p.rot.y -= ax.x * t.turnRate * (drifting ? t.driftTurn : 1) * Math.min(1, Math.abs(d.speed) / 4) * Math.sign(d.speed || 1) * dt;
  // the direction the kart actually travels catches up with where it points (slowly while drifting)
  d.heading = d.heading ?? p.rot.y;
  d.heading += (p.rot.y - d.heading) * Math.min(1, (drifting ? t.driftGrip : t.grip) * dt);
  p.vel.set(Math.sin(d.heading) * d.speed, 0, Math.cos(d.heading) * d.speed);
}
