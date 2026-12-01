// The ball breaks the brick it hits (tough bricks take two) and bounces off it.
export default function smash(g) {
  const b = g.first('ball');
  if (!b || b.data.waiting || g.over) return;
  for (const k of g.all('brick')) {
    const dx = b.pos.x - k.pos.x, dz = b.pos.z - k.pos.z;
    if (Math.abs(dx) > 0.9 + b.radius || Math.abs(dz) > 0.4 + b.radius) continue;
    if (Math.abs(dx) / 0.9 > Math.abs(dz) / 0.4) b.vel.x = Math.sign(dx) * Math.abs(b.vel.x);
    else b.vel.z = Math.sign(dz) * Math.abs(b.vel.z);
    b.vel.scale(g.tune.speedUp);
    k.data.hp = (k.data.hp ?? 1) - 1;
    if (k.data.hp > 0) { g.sfx('wall'); return; }
    g.remove(k);
    g.state.score += 1;
    g.emit('brick');
    g.sfx('brick');
    if (g.count('brick') === 0) { g.sfx('win'); g.end('cleared'); }
    return;
  }
}
