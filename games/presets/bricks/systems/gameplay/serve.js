// With no ball in play, one waits on the paddle; space (or a short wait) serves it.
export default function serve(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  let ball = g.first('ball');
  if (!ball) { ball = g.spawn('ball', { data: { waiting: true } }); g.state.serveClock = 0; }
  if (!ball.data.waiting) return;
  ball.pos.set(p.pos.x, 0, p.pos.z - 0.7);
  ball.vel.set(0, 0, 0);
  g.state.serveClock += dt;
  if (!g.input.pressed('serve') && g.state.serveClock < g.tune.serveDelay) return;
  ball.data.waiting = false;
  const s = g.tune.ballSpeed;
  ball.vel.set(g.random(-0.5, 0.5) * s, 0, -0.85 * s);
  g.emit('serve');
  g.sfx('serve');
}
