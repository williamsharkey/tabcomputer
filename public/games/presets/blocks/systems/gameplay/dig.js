// Dig: remove the top block of the cell in front of you. Ore scores; stone goes in your pack.
export default function dig(g) {
  const p = g.player;
  if (!p || g.over || !g.input.pressed('dig')) return;
  const x = Math.round(p.pos.x + Math.sin(p.rot.y) * g.tune.reach), z = Math.round(p.pos.z + Math.cos(p.rot.y) * g.tune.reach);
  const cell = g.all('block').filter((b) => b.pos.x === x && b.pos.z === z);
  if (!cell.length) return;
  const top = cell.reduce((a, b) => (b.data.level > a.data.level ? b : a));
  g.remove(top);
  if (top.prefab === 'ore') { g.state.ore += 1; g.state.score += g.tune.orePoints; g.sfx('ore'); g.emit('ore'); }
  else { g.state.stone += 1; g.sfx('dig'); g.emit('dig'); }
  if (g.count('ore') === 0) { g.sfx('win'); g.end('all the ore'); }
}
