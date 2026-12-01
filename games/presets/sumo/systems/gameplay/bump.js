// Fighters that touch bounce apart: the one hit takes the hitter's speed (knockback 1 = a perfect bounce).
export default function bump(g) {
  const all = g.all('fighter').filter((f) => !f.data.falling);
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const n = b.pos.clone().sub(a.pos); n.y = 0;
      const d = n.len();
      if (d === 0 || d > a.radius + b.radius) continue;
      n.scale(1 / d);
      const push = (a.radius + b.radius - d) / 2;
      a.pos.add(n, -push); b.pos.add(n, push);
      const closing = (a.vel.x - b.vel.x) * n.x + (a.vel.z - b.vel.z) * n.z;
      if (closing <= 0) continue;
      const k = closing * g.tune.knockback;
      a.vel.add(n, -k); b.vel.add(n, k);
      g.sfx('bump');
      g.emit('bump');
    }
  }
}
