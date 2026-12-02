// A spot with a crate on it is covered (it stops being a goal). All covered wins.
export default function spots(g) {
  if (g.over) return;
  let covered = 0;
  g.each('spot', (pad) => {
    const on = g.all('crate').some((c) => c.pos.x === pad.pos.x && c.pos.z === pad.pos.z);
    if (on) { covered++; pad.tags.delete('goal'); } else pad.tags.add('goal');
  });
  if (covered > g.state.covered) { g.sfx('click'); g.emit('covered'); }
  // a point per covered spot (added, so another game's points in a combined game stay)
  g.state.score += covered - g.state.covered;
  g.state.covered = covered;
  if (covered === g.count('spot')) { g.sfx('win'); g.end(g.state.moves ? `solved in ${g.state.moves} moves` : `solved in ${g.state.pushes} pushes`); }
}
