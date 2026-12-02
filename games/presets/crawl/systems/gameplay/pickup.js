// Keys go in your pocket; coins are points. (Other games' pickups are theirs to collect.)
export default function pickup(g) {
  const p = g.player;
  if (!p || g.over) return;
  for (const it of [...g.touching(p, 'key'), ...g.touching(p, 'gold')]) {
    g.remove(it);
    if (it.has('key')) { g.state.keys += 1; g.sfx('key'); g.hud.message('A KEY', 1.5, g.t); }
    else { g.state.score += g.tune.coinPoints; g.sfx('coin'); }
    g.emit(it.has('key') ? 'key' : 'coin');
  }
}
