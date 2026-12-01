// Fences: everyone stays in the meadow; the only way out is the gap at the top, into the pen. Penned sheep stay in.
export default function fence(g) {
  const { fieldX: fx, fieldZ: fz, penHalf: ph, penDepth: pd } = g.tune;
  for (const e of [...g.all('sheep'), g.player]) {
    if (!e) continue;
    const inGap = Math.abs(e.pos.x) < ph - e.radius && !e.has('player');
    const top = e.data.penned ? -fz - pd + e.radius : inGap ? -fz - pd + e.radius : -fz + e.radius;
    const bottom = e.data.penned ? -fz - e.radius : fz;
    const sideX = e.pos.z < -fz ? ph - e.radius : fx;
    if (e.pos.z < top) { e.pos.z = top; e.vel.z = Math.abs(e.vel.z) * 0.3; }
    if (e.pos.z > bottom) { e.pos.z = bottom; e.vel.z = -Math.abs(e.vel.z) * 0.3; }
    if (Math.abs(e.pos.x) > sideX) { e.pos.x = Math.sign(e.pos.x) * sideX; e.vel.x *= -0.3; }
  }
}
