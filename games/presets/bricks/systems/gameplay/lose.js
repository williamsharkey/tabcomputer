// A ball that gets past the paddle is lost; out of balls ends the game.
export default function lose(g) {
  const b = g.first('ball');
  if (!b || g.over || b.pos.z < g.tune.bottom) return;
  g.remove(b);
  g.state.lives -= 1;
  g.emit('lost');
  g.sfx('lost');
  if (g.state.lives <= 0) g.end('out of balls');
}
