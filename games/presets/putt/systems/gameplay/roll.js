// The ball slows down on the grass, and bounces off the rails and bumpers (anything solid).
export default function roll(g, dt) {
  const b = g.first('golfball');
  if (!b) return;
  const t = g.tune;
  const speed = b.vel.len();
  const slower = Math.max(0, speed - (t.rollFriction + t.drag * speed) * dt);
  b.vel.scale(speed > 0 ? slower / speed : 0);
  let bounced = false;
  if (Math.abs(b.pos.x) > t.width - b.radius) { b.pos.x = Math.sign(b.pos.x) * (t.width - b.radius); b.vel.x *= -t.bounce; bounced = true; }
  if (Math.abs(b.pos.z) > t.length - b.radius) { b.pos.z = Math.sign(b.pos.z) * (t.length - b.radius); b.vel.z *= -t.bounce; bounced = true; }
  for (const s of g.touching(b, 'solid')) {
    const n = b.pos.clone().sub(s.pos); n.y = 0; n.norm();
    b.pos.copy(s.pos).add(n, s.radius + b.radius + 0.01);
    const into = b.vel.x * n.x + b.vel.z * n.z;
    if (into < 0) { b.vel.add(n, -2 * into); b.vel.scale(t.bounce); bounced = true; }
  }
  if (bounced) { g.sfx('bonk'); g.emit('bonk'); }
}
