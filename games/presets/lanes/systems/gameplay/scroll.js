// The world slides toward the runner, a little faster as the run goes on; a barrier that slides past is dodged.
export default function scroll(g, dt) {
  if (g.over) { g.each('scroll', (e) => e.vel.set(0, 0, 0)); return; }
  g.state.speed = Math.min(g.tune.maxSpeed, g.state.speed + g.tune.speedGain * dt);
  // a point a meter (added, so another game's points in a combined game stay); coins add theirs in coins.js
  const before = Math.floor(g.state.distance);
  g.state.distance += g.state.speed * dt;
  g.state.score += Math.floor(g.state.distance) - before;
  g.each('scroll', (e) => {
    e.vel.set(0, 0, g.state.speed);
    if (e.pos.z < g.tune.behind) return;
    if (e.prefab === 'barrier') g.emit('dodged'); // it went by without a crash
    g.remove(e);
  });
}
