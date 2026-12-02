// The player fires at the nearest enemy in range; bolts hurt what they hit.
export default function shoot(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  g.state.fireClock = (g.state.fireClock ?? 0) + dt;
  if (g.state.fireClock >= g.tune.fireEvery) {
    const target = g.nearest(p, 'enemy', g.tune.range);
    if (target) {
      g.state.fireClock = 0;
      const dir = target.pos.clone().sub(p.pos); dir.y = 0; dir.norm();
      g.spawn('bolt', { pos: p.pos.toArray(), vel: [dir.x * g.tune.boltSpeed, 0, dir.z * g.tune.boltSpeed] });
      g.sfx('shoot');
    }
  }
  g.each('projectile', (b) => {
    if (b.age > g.tune.boltLife) return g.remove(b);
    const hit = g.touching(b, 'enemy')[0];
    if (!hit) return;
    g.remove(b);
    hit.data.hp -= 1;
    if (hit.data.hp <= 0) {
      g.remove(hit);
      g.state.score += 1;
      g.emit('kill', hit);
      g.sfx('kill');
      g.spawn('gem', { pos: [hit.pos.x, 0, hit.pos.z] });
    } else g.sfx('hit');
  });
}
