// Left/right slide the paddle between the walls.
export default function paddle(g) {
  const p = g.player;
  if (!p) return;
  const x = g.over ? 0 : g.input.axis('move').x;
  p.vel.set(x * g.tune.paddleSpeed, 0, 0);
  const lim = g.tune.width - g.tune.paddleWidth / 2;
  p.pos.x = Math.max(-lim, Math.min(lim, p.pos.x));
}
