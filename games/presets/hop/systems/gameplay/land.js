// Falling onto a platform's top stops you there (you can jump up through from below).
export default function land(g) {
  const p = g.player;
  if (!p) return;
  const was = p.data.onPlatform;
  p.data.onPlatform = false;
  if (p.vel.y > 0) return;
  g.each('platform', (s) => {
    const top = s.pos.y;
    const over = Math.abs(p.pos.x - s.pos.x) <= s.scale.x / 2 && Math.abs(p.pos.z - s.pos.z) <= 1;
    if (over && p.pos.y <= top && p.pos.y > top - 0.6) { p.pos.y = top; p.vel.y = 0; p.grounded = true; p.data.onPlatform = true; }
  });
  if (p.data.onPlatform && !was) g.emit('land');
}
