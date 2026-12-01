// WASD moves; you face where you aim (arrows), else where you walk. Pillars block.
export default function strafe(g) {
  const p = g.player;
  if (!p || g.over) { if (p) p.vel.set(0, 0, 0); return; }
  const dir = g.moveDir();
  const aim = g.moveDir('aim');
  p.vel.set(dir.x * g.tune.speed, 0, dir.z * g.tune.speed);
  const face = aim.x || aim.z ? aim : dir;
  if (face.x || face.z) p.rot.y = Math.atan2(face.x, face.z);
  for (const s of g.touching(p, 'solid')) { const away = p.pos.clone().sub(s.pos); away.y = 0; p.pos.add(away.norm(), 0.1); }
  const a = g.tune.arena;
  p.pos.x = Math.max(-a, Math.min(a, p.pos.x));
  p.pos.z = Math.max(-a, Math.min(a, p.pos.z));
}
