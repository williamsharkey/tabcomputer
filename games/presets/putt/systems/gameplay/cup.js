// The ball rolling slowly over the cup drops in; the cup moves to the next hole. The last hole ends the round.
export default function cup(g) {
  const p = g.first('golfball'), c = g.first('cup');
  if (!p || !c || g.over) return;
  if (p.pos.dist2d(c.pos) > g.tune.cupRadius || p.vel.len() > g.tune.sinkSpeed) return;
  p.vel.set(0, 0, 0);
  g.state.score += 1;
  g.emit('sunk');
  g.sfx('sunk');
  const next = g.state.holes[g.state.hole];
  if (!next) return g.end(`${g.state.strokes} strokes`);
  g.state.hole += 1;
  c.pos.set(next[0], 0, next[1]);
  g.hud.message(`HOLE ${g.state.hole}`, 2, g.t);
}
