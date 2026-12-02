// Fences keep the sheep in the meadow; the only way out is the gap at the top, into the pen. Penned sheep stay in.
export default function fence(g) {
  const { fieldX: fx, fieldZ: fz, penHalf: ph, penDepth: pd } = g.tune;
  g.each('sheep', (e) => {
    const inGap = Math.abs(e.pos.x) < ph - e.radius;
    const top = e.data.penned || inGap ? -fz - pd + e.radius : -fz + e.radius;
    const bottom = e.data.penned ? -fz - e.radius : fz;
    const sideX = e.pos.z < -fz ? ph - e.radius : fx;
    // running into the fence turns a sheep back (a knock faster than 1 m/s is an event; leaning on it is not)
    let hit = false;
    if (e.pos.z < top) { hit ||= e.vel.z < -1; e.pos.z = top; e.vel.z = Math.abs(e.vel.z) * 0.3; }
    if (e.pos.z > bottom) { hit ||= e.vel.z > 1; e.pos.z = bottom; e.vel.z = -Math.abs(e.vel.z) * 0.3; }
    if (Math.abs(e.pos.x) > sideX) { hit ||= e.vel.x * Math.sign(e.pos.x) > 1; e.pos.x = Math.sign(e.pos.x) * sideX; e.vel.x *= -0.3; }
    if (hit) g.emit('fenced', e);
  });
}
