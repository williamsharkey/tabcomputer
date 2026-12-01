// Walk with the move keys inside the arena; stones block.
export default function walk(g) {
  const p = g.player;
  if (!p || g.over) { if (p) p.vel.set(0, 0, 0); return; }
  const dir = g.moveDir();
  p.vel.set(dir.x * g.tune.speed, 0, dir.z * g.tune.speed);
  if (dir.x || dir.z) p.rot.y = Math.atan2(dir.x, dir.z);
  for (const s of g.touching(p, 'solid')) { const away = p.pos.clone().sub(s.pos); away.y = 0; p.pos.add(away.norm(), 0.08); }
  const a = g.tune.arena;
  p.pos.x = Math.max(-a, Math.min(a, p.pos.x));
  p.pos.z = Math.max(-a, Math.min(a, p.pos.z));
}
