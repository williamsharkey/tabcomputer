// Each rival goes for the nearest other fighter and dashes when close, but backs off the edge.
export default function rivals(g, dt) {
  g.each('enemy', (e) => {
    if (e.data.falling) return;
    if (g.over) { e.vel.set(0, 0, 0); return; }
    const foe = g.near(e, 'fighter').find((f) => !f.data.falling);
    const want = g.vec(0, 0, 0);
    if (foe) want.copy(foe.pos).sub(e.pos);
    if (e.pos.len2d() > g.tune.radius - g.tune.aiEdge) want.copy(e.pos).scale(-1);
    want.y = 0; want.norm();
    e.vel.add(want, g.tune.aiAccel * dt);
    e.vel.scale(Math.max(0, 1 - g.tune.friction * dt));
    e.rot.y = Math.atan2(want.x, want.z);
    e.data.dashClock = (e.data.dashClock ?? g.random(0, 1)) + dt;
    if (foe && foe.pos.dist2d(e.pos) < g.tune.aiDashRange && e.data.dashClock > g.tune.aiDashEvery) {
      e.data.dashClock = 0;
      e.vel.set(want.x * g.tune.dashSpeed, 0, want.z * g.tune.dashSpeed);
      g.emit('dash', e);
    }
  });
}
