// Drones arrive at the arena's edge, more often as time goes on.
export default function spawn(g, dt) {
  if (!g.player || g.over) return;
  g.state.spawnClock = (g.state.spawnClock ?? 0) + dt;
  const every = g.tune.spawnEvery / (1 + g.t / 60);
  if (g.state.spawnClock < every) return;
  g.state.spawnClock = 0;
  const a = g.tune.arena, side = g.pick([0, 1, 2, 3]), s = g.random(-a, a);
  const pos = [[s, 0, -a], [s, 0, a], [-a, 0, s], [a, 0, s]][side];
  g.spawn('drone', { pos });
  g.emit('drone');
}
