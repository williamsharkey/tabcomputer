// Enemies arrive around the player, faster each wave (a wave lasts waveTime seconds).
export default function waves(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  const wave = 1 + Math.floor(g.t / g.tune.waveTime);
  if (wave > g.state.wave) { g.emit('wave'); g.hud.message(`WAVE ${wave}`, 2, g.t); }
  g.state.wave = wave;
  g.state.spawnClock = (g.state.spawnClock ?? 0) + dt;
  const every = g.tune.spawnEvery / Math.sqrt(g.state.wave);
  while (g.state.spawnClock >= every) {
    g.state.spawnClock -= every;
    const a = g.random(0, Math.PI * 2);
    const r = g.random(g.tune.spawnNear, g.tune.spawnFar);
    g.spawn('zombie', { pos: [p.pos.x + Math.cos(a) * r, 0, p.pos.z + Math.sin(a) * r] });
  }
}
