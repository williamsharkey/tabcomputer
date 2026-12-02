// When the glider reaches a ring, close enough to its middle scores; otherwise it's a miss. Either way the ring is done. (A player that can't fly only has to be between its sides.)
export default function rings(g) {
  const p = g.player;
  if (!p || g.over) return;
  g.each('ring', (r) => {
    if (r.pos.z < p.pos.z) return;
    g.remove(r);
    const off = p.data.glider ? Math.hypot(p.pos.x - r.pos.x, p.pos.y - r.pos.y) : Math.abs(p.pos.x - r.pos.x);
    if (off > g.tune.ringRadius) { g.state.missed += 1; g.sfx('miss'); g.emit('passed'); return; }
    g.state.score += 1;
    g.state.time += g.tune.ringTime;
    g.emit('ring');
    g.sfx('ring');
  });
}
