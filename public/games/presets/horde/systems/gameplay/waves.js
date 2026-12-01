// Enemies arrive around the player, faster each wave (a wave lasts 20 s).
export default function waves(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  g.state.wave = 1 + Math.floor(g.t / 20);
  g.state.spawnClock = (g.state.spawnClock ?? 0) + dt;
  const every = g.tune.spawnEvery / Math.sqrt(g.state.wave);
  while (g.state.spawnClock >= every) {
    g.state.spawnClock -= every;
    const a = g.random(0, Math.PI * 2);
    const r = g.random(12, 16);
    g.spawn('zombie', { pos: [p.pos.x + Math.cos(a) * r, 0, p.pos.z + Math.sin(a) * r] });
  }
}
