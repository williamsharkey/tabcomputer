// Tilting (the move keys) speeds the marble that way; it keeps rolling and slows down by itself.
export default function roll(g, dt) {
  const p = g.player;
  if (!p) return;
  if (g.over) { p.vel.set(0, 0, 0); return; }
  p.vel.add(g.moveDir(), g.tune.tilt * dt);
  p.vel.scale(Math.max(0, 1 - g.tune.friction * dt));
  // top speed: a boost sets p.data.boost (1.5 = half as fast again) and this cap follows it
  const top = g.tune.maxSpeed * (p.data.boost ?? 1), speed = p.vel.len();
  if (speed > top) p.vel.scale(top / speed);
}
