// Walls are boxes (scale = size): the marble is pushed out and bounces back off them.
export default function walls(g) {
  const p = g.player;
  if (!p) return;
  g.each('solid', (w) => {
    const dx = p.pos.x - w.pos.x, dz = p.pos.z - w.pos.z;
    const ox = w.scale.x / 2 + p.radius - Math.abs(dx), oz = w.scale.z / 2 + p.radius - Math.abs(dz);
    if (ox <= 0 || oz <= 0) return;
    if (ox < oz) { p.pos.x += Math.sign(dx) * ox; p.vel.x = Math.sign(dx) * Math.abs(p.vel.x) * g.tune.bounce; }
    else { p.pos.z += Math.sign(dz) * oz; p.vel.z = Math.sign(dz) * Math.abs(p.vel.z) * g.tune.bounce; }
    if (p.vel.len() > 2) { g.sfx('clack'); g.emit('clack'); }
  });
}
