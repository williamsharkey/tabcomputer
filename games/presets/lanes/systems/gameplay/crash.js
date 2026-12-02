// Running into a barrier (not jumping over it) costs a life; no lives left ends the run.
export default function crash(g) {
  const p = g.player;
  if (!p || g.over || p.pos.y > g.tune.barrierHeight) return;
  for (const b of g.touching(p, 'barrier')) {
    g.remove(b);
    g.state.lives -= 1;
    g.emit('crash');
    g.sfx('crash');
    if (g.state.lives <= 0) g.end(`ran ${Math.floor(g.state.distance)} m`);
  }
}
