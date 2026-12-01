// Walk with the move keys; hold shift to sneak (slower). Stay inside the area.
export default function sneak(g) {
  const p = g.player;
  if (!p || g.over) { if (p) p.vel.set(0, 0, 0); return; }
  const dir = g.moveDir();
  const speed = g.input.held('sneak') ? g.tune.sneakSpeed : g.tune.speed;
  p.vel.set(dir.x * speed, 0, dir.z * speed);
  if (dir.x || dir.z) p.rot.y = Math.atan2(dir.x, dir.z);
  const a = g.tune.arena;
  p.pos.x = Math.max(-a, Math.min(a, p.pos.x));
  p.pos.z = Math.max(-a, Math.min(a, p.pos.z));
}
