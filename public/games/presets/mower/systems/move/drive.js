// Drive the mower with the move keys; space boosts. Rocks block it.
export default function drive(g, dt) {
  const p = g.player;
  if (!p || g.over) { if (p) p.vel.set(0, 0, 0); return; }
  const dir = g.moveDir();
  const speed = g.input.held('boost') ? g.tune.boostSpeed : g.tune.speed;
  p.vel.set(dir.x * speed, 0, dir.z * speed);
  if (dir.x || dir.z) p.rot.y = Math.atan2(dir.x, dir.z);
  for (const rock of g.touching(p, 'solid')) {
    const away = p.pos.clone().sub(rock.pos); away.y = 0; away.norm();
    p.pos.add(away, 0.08);
  }
  const a = g.tune.arena;
  p.pos.x = Math.max(-a, Math.min(a, p.pos.x));
  p.pos.z = Math.max(-a, Math.min(a, p.pos.z));
}
