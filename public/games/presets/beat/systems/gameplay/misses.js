// A note that slides past the line unhit is a miss; too many misses ends the song.
export default function misses(g) {
  if (g.over) { g.each('note', (n) => n.vel.set(0, 0, 0)); return; }
  g.each('note', (n) => {
    if (n.pos.z / g.tune.noteSpeed <= g.tune.window) return;
    g.remove(n);
    g.state.misses += 1;
    g.state.combo = 0;
    g.emit('miss');
    if (g.state.misses >= g.tune.maxMisses) g.end(`best combo ${g.state.best}`);
  });
}
