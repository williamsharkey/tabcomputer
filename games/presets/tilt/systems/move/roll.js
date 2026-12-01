// Tilting (the move keys) speeds the marble that way; it keeps rolling and slows down by itself.
export default function roll(g, dt) {
  const p = g.player;
  if (!p) return;
  if (g.over) { p.vel.set(0, 0, 0); return; }
  p.vel.add(g.moveDir(), g.tune.tilt * dt);
  p.vel.scale(Math.max(0, 1 - g.tune.friction * dt));
  const speed = p.vel.len();
  if (speed > g.tune.maxSpeed) p.vel.scale(g.tune.maxSpeed / speed);
}
