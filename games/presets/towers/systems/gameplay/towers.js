// Each tower shoots at the nearest creep in range, now and then.
export default function towers(g, dt) {
  if (g.over) return;
  g.each('tower', (t) => {
    t.data.clock = (t.data.clock ?? 0) + dt;
    if (t.data.clock < g.tune.fireEvery) return;
    const target = g.nearest(t, 'enemy', g.tune.range);
    if (!target) return;
    t.data.clock = 0;
    const dir = target.pos.clone().sub(t.pos); dir.y = 0; dir.norm();
    g.spawn('dart', { pos: t.pos.toArray(), vel: [dir.x * g.tune.boltSpeed, 0, dir.z * g.tune.boltSpeed] });
    g.emit('shot', t);
    g.sfx('shoot');
  });
}
