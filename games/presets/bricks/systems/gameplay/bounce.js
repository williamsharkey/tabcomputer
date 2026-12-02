// The ball bounces off the side walls, the top, and the paddle (hit near an end to angle it; a little spin so it never loops).
export default function bounce(g) {
  const p = g.player, b = g.first('ball');
  if (!p || !b || b.data.waiting) return;
  const { width, top } = g.tune;
  if (Math.abs(b.pos.x) > width - b.radius) { b.vel.x = -Math.sign(b.pos.x) * Math.abs(b.vel.x); g.sfx('wall'); }
  if (b.pos.z < top + b.radius) { b.vel.z = Math.abs(b.vel.z); g.sfx('wall'); }
  const off = (b.pos.x - p.pos.x) / (g.tune.paddleWidth / 2);
  if (b.vel.z > 0 && Math.abs(off) <= 1.1 && Math.abs(b.pos.z - (p.pos.z - 0.3)) < 0.35) {
    const speed = b.vel.len();
    b.vel.set(off * 0.8 + g.random(-0.25, 0.25), 0, -1).norm().scale(speed);
    g.emit('paddle');
    g.sfx('paddle');
  }
}
