// Grass the mower touches is cut: a point each. All cut wins.
export default function mow(g) {
  const p = g.player;
  if (!p || g.over) return;
  for (const grass of g.touching(p, 'grass')) {
    g.remove(grass);
    g.state.score += 1;
    g.sfx('mow');
    g.emit('mowed');
  }
  if (g.count('grass') === 0) { g.sfx('win'); g.end('all mowed'); }
}
