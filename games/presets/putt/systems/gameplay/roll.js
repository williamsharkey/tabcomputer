// The ball slows down on the grass, and bounces off the rails and bumpers.
export default function roll(g, dt) {
  const p = g.player;
  if (!p) return;
  const t = g.tune;
  const speed = p.vel.len();
  const slower = Math.max(0, speed - (t.rollFriction + t.drag * speed) * dt);
  p.vel.scale(speed > 0 ? slower / speed : 0);
  if (Math.abs(p.pos.x) > t.width - p.radius) { p.pos.x = Math.sign(p.pos.x) * (t.width - p.radius); p.vel.x *= -t.bounce; g.sfx('bonk'); }
  if (Math.abs(p.pos.z) > t.length - p.radius) { p.pos.z = Math.sign(p.pos.z) * (t.length - p.radius); p.vel.z *= -t.bounce; g.sfx('bonk'); }
  for (const b of g.touching(p, 'solid')) {
    const n = p.pos.clone().sub(b.pos); n.y = 0; n.norm();
    p.pos.copy(b.pos).add(n, b.radius + p.radius + 0.01);
    const into = p.vel.x * n.x + p.vel.z * n.z;
    if (into < 0) { p.vel.add(n, -2 * into); p.vel.scale(t.bounce); g.sfx('bonk'); }
  }
}
