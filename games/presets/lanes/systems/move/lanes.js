// Left/right hop one lane over (let go to hop again); space jumps.
export default function lanes(g) {
  const p = g.player;
  if (!p) return;
  p.gravity = g.tune.gravity;
  if (g.over) { p.vel.x = 0; return; }
  const x = g.input.axis('move').x;
  if (Math.abs(x) < 0.5) p.data.ready = true;
  else if (p.data.ready !== false) { p.data.lane = Math.max(-1, Math.min(1, p.data.lane + Math.sign(x))); p.data.ready = false; g.sfx('swish'); }
  const want = p.data.lane * g.tune.laneWidth;
  p.vel.x = Math.max(-1, Math.min(1, (want - p.pos.x) * 4)) * g.tune.laneSpeed;
  if (Math.abs(want - p.pos.x) < 0.05) { p.pos.x = want; p.vel.x = 0; }
  if (g.input.pressed('jump') && p.grounded) { p.vel.y = g.tune.jumpSpeed; g.sfx('jump'); }
}
