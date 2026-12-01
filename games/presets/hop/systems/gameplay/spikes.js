// Landing on spikes costs a life and knocks you back; no lives left ends the game.
export default function spikes(g) {
  const p = g.player;
  if (!p || g.over || p.pos.y > g.tune.spikeHeight || !g.touching(p, 'hazard').length) return;
  g.state.lives -= 1;
  g.sfx('hurt');
  g.emit('hurt');
  p.pos.x -= g.tune.knockback; p.vel.y = g.tune.jumpSpeed;
  if (g.state.lives <= 0) g.end('out of lives');
}
