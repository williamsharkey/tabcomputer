// A pad with a crate on it is covered (it stops being a goal). All covered wins.
export default function pads(g) {
  if (g.over) return;
  let covered = 0;
  g.each('pad', (pad) => {
    const on = g.all('crate').some((c) => c.pos.x === pad.pos.x && c.pos.z === pad.pos.z);
    if (on) { covered++; pad.tags.delete('goal'); } else pad.tags.add('goal');
  });
  if (covered > g.state.score) { g.sfx('click'); g.emit('covered'); }
  g.state.score = covered;
  if (covered === g.count('pad')) { g.sfx('win'); g.end(`solved in ${g.state.moves} moves`); }
}
