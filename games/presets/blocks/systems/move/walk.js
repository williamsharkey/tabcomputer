// Walk with the move keys inside the field; you face the way you walk.
export default function walk(g) {
  const p = g.player;
  if (!p || g.over) { if (p) p.vel.set(0, 0, 0); return; }
  const dir = g.moveDir();
  p.vel.set(dir.x * g.tune.speed, 0, dir.z * g.tune.speed);
  if (dir.x || dir.z) p.rot.y = Math.atan2(dir.x, dir.z);
  const f = g.tune.field + 0.5;
  p.pos.x = Math.max(-f, Math.min(f, p.pos.x));
  p.pos.z = Math.max(-f, Math.min(f, p.pos.z));
}
