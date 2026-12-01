// Rolling over a hole's middle drops the marble: a life is lost and it comes back at the last checkpoint.
export default function holes(g) {
  const p = g.player;
  if (!p || g.over) return;
  if (!g.near(p, 'hazard', g.tune.holeRadius).length) return;
  g.state.lives -= 1;
  g.emit('fell');
  g.sfx('fall');
  p.pos.set(...g.state.checkpoint); p.vel.set(0, 0, 0);
  if (g.state.lives <= 0) g.end('out of marbles');
}
