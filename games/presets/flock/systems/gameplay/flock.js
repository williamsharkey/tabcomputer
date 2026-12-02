// Boids: each sheep keeps apart from close sheep, matches its neighbors' heading, drifts to their middle, and runs from the dog.
export default function flock(g, dt) {
  const t = g.tune, dog = g.player;
  g.each('sheep', (s) => {
    const push = g.vec(0, 0, 0), heading = g.vec(0, 0, 0), middle = g.vec(0, 0, 0);
    const near = g.near(s, 'sheep', t.neighbor);
    for (const o of near) {
      const d = s.pos.dist2d(o.pos);
      if (d < t.separation) push.add(s.pos.clone().sub(o.pos).scale(1 / Math.max(d * d, 0.01)));
      heading.add(o.vel); middle.add(o.pos);
    }
    if (near.length) {
      heading.scale(1 / near.length).sub(s.vel);
      middle.scale(1 / near.length).sub(s.pos);
    }
    const steer = push.scale(2).add(heading, 0.5).add(middle, 0.3).scale(t.flockForce);
    // the player (the dog, or whoever plays) scares loose sheep nearby: they run, and a newly scared one is spooked
    const scared = dog && !s.data.penned && dog.pos.dist2d(s.pos) < t.fear;
    if (scared) steer.add(s.pos.clone().sub(dog.pos).norm(), t.fearForce * (1 - dog.pos.dist2d(s.pos) / t.fear));
    if (scared && !s.data.spooked) g.emit('spooked', s);
    s.data.spooked = !!scared;
    steer.y = 0;
    s.vel.add(steer, dt).scale(Math.max(0, 1 - t.drag * dt));
    const speed = s.vel.len();
    if (speed > t.sheepSpeed) s.vel.scale(t.sheepSpeed / speed);
    if (speed > 0.3) s.rot.y = Math.atan2(s.vel.x, s.vel.z);
  });
}
