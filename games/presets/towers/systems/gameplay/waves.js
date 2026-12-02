// Creeps appear at the start of the path; each wave they are tougher.
export default function waves(g, dt) {
  if (!g.player || g.over) return;
  const wave = 1 + Math.floor(g.t / g.tune.waveEvery);
  if (wave > g.state.wave) g.emit('wave');
  g.state.wave = wave;
  g.state.spawnClock = (g.state.spawnClock ?? 0) + dt;
  if (g.state.spawnClock < g.tune.spawnEvery) return;
  g.state.spawnClock = 0;
  const start = g.all('waypoint').find((w) => w.data.index === 0);
  if (start) g.spawn('creep', { pos: start.pos.toArray(), data: { hp: g.tune.creepHp + g.state.wave - 1, wp: 1 } });
}
