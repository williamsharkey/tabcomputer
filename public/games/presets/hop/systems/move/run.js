// Run left and right; jump when standing on something. Gravity pulls you down.
export default function run(g) {
  const p = g.player;
  if (!p) return;
  p.gravity = g.tune.gravity;
  if (g.over) { p.vel.x = 0; return; }
  const x = g.moveDir().x;
  p.vel.set(x * g.tune.speed, p.vel.y, 0);
  if (x) p.rot.y = x > 0 ? 1.57 : -1.57;
  if (g.input.pressed('jump') && p.grounded) { p.vel.y = g.tune.jumpSpeed; p.grounded = false; g.sfx('jump'); }
}
