// Walk the dog with the move keys; hold shift to run. The dog stays in the meadow (it can't go into the pen).
export default function run(g) {
  const p = g.player;
  if (!p || g.over) { if (p) p.vel.set(0, 0, 0); return; }
  const dir = g.moveDir();
  const speed = g.input.held('run') ? g.tune.runSpeed : g.tune.speed;
  p.vel.set(dir.x * speed, 0, dir.z * speed);
  if (dir.x || dir.z) p.rot.y = Math.atan2(dir.x, dir.z);
  const { fieldX: fx, fieldZ: fz } = g.tune;
  if (p.pos.z < -fz + p.radius) { p.pos.z = -fz + p.radius; p.vel.z = Math.max(0, p.vel.z); }
  if (p.pos.z > fz) { p.pos.z = fz; p.vel.z = Math.min(0, p.vel.z); }
  if (Math.abs(p.pos.x) > fx) { p.pos.x = Math.sign(p.pos.x) * fx; p.vel.x = 0; }
}
