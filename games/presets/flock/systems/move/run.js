// Walk the dog with the move keys; hold shift to run.
export default function run(g) {
  const p = g.player;
  if (!p || g.over) { if (p) p.vel.set(0, 0, 0); return; }
  const dir = g.moveDir();
  const speed = g.input.held('run') ? g.tune.runSpeed : g.tune.speed;
  p.vel.set(dir.x * speed, 0, dir.z * speed);
  if (dir.x || dir.z) p.rot.y = Math.atan2(dir.x, dir.z);
}
