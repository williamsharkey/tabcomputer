// A guard sees the player inside its cone (range + angle) unless a wall is in the way. Seen fills the alarm.
function blocked(g, a, b) {
  for (let k = 0.2; k < 1; k += 0.2) {
    const x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k;
    if (g.all('solid').some((w) => Math.abs(x - w.pos.x) < w.scale.x / 2 && Math.abs(z - w.pos.z) < w.scale.z / 2)) return true;
  }
  return false;
}

export default function vision(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  const half = (g.tune.viewAngle / 2) * (Math.PI / 180);
  g.state.seen = g.all('guard').some((e) => {
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
    if (Math.hypot(dx, dz) > g.tune.viewRange) return false;
    const off = Math.atan2(dx, dz) - e.rot.y;
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > half) return false;
    return !blocked(g, e.pos, p.pos);
  });
  const before = g.state.alarm;
  g.state.alarm = Math.max(0, Math.min(1, before + (g.state.seen ? g.tune.alarmRate : -g.tune.alarmCalm) * dt));
  if (g.state.seen && before === 0) { g.sfx('spotted'); g.emit('spotted'); }
  if (g.state.alarm === 1) { g.sfx('caught'); g.end('caught'); }
}
