// The world slides toward the runner, a little faster as the run goes on.
export default function scroll(g, dt) {
  if (g.over) { g.each('scroll', (e) => e.vel.set(0, 0, 0)); return; }
  g.state.speed = Math.min(g.tune.maxSpeed, g.state.speed + g.tune.speedGain * dt);
  g.state.distance += g.state.speed * dt;
  g.state.score = Math.floor(g.state.distance) + g.state.coins * g.tune.coinPoints;
  g.each('scroll', (e) => {
    e.vel.set(0, 0, g.state.speed);
    if (e.pos.z > 8) g.remove(e);
  });
}
