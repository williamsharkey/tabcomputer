// Each guard walks its route point to point, looping, facing the way it walks; it turns at each point.
export default function patrol(g) {
  g.each('guard', (e) => {
    if (g.over) { e.vel.set(0, 0, 0); return; }
    const [x, z] = e.data.route[e.data.leg];
    const to = g.vec(x - e.pos.x, 0, z - e.pos.z);
    if (to.len() < 0.2) { e.data.leg = (e.data.leg + 1) % e.data.route.length; g.emit('turn', e); return; }
    to.norm();
    e.vel.set(to.x * g.tune.guardSpeed, 0, to.z * g.tune.guardSpeed);
    e.rot.y = Math.atan2(to.x, to.z);
  });
}
