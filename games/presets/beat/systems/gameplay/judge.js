// Pressing a lane's key hits the note nearest the line in that lane, if it is close enough in time.
export default function judge(g) {
  if (!g.player || g.over) return;
  for (let lane = 0; lane < 3; lane++) {
    if (!g.input.pressed(`lane${lane}`)) continue;
    const ours = g.all('note').filter((n) => n.data.lane === lane);
    ours.sort((a, b) => Math.abs(a.pos.z) - Math.abs(b.pos.z));
    const note = ours[0];
    const off = note ? Math.abs(note.pos.z) / g.tune.noteSpeed : Infinity;
    if (off > g.tune.window) { g.state.combo = 0; g.sfx('bad'); continue; }
    g.remove(note);
    g.state.combo += 1;
    g.state.best = Math.max(g.state.best, g.state.combo);
    g.state.score += off <= g.tune.perfect ? g.tune.perfectPoints : g.tune.goodPoints;
    g.emit(off <= g.tune.perfect ? 'perfect' : 'good');
    g.sfx('hit');
  }
}
