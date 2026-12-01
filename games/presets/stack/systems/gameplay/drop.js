// Space drops the block: the part over the tower stays, the overhang falls off as a chip.
export default function drop(g) {
  const p = g.player;
  if (!p || g.over || !g.input.pressed('drop')) return;
  // only Stack's own sliding block has an axis (in a combined game, the base's player doesn't)
  if (!p.data.axis || !g.state.top) return;
  const top = g.state.top, ax = p.data.axis, size = ax === 'x' ? 'w' : 'd';
  let off = p.pos[ax] - top[ax];
  if (Math.abs(off) < g.tune.perfect) { off = 0; g.state.score += g.tune.perfectBonus; g.sfx('perfect'); }
  const keep = top[size] - Math.abs(off);
  if (keep <= 0) { g.sfx('miss'); p.gravity = 20; return g.end(`tower of ${g.state.level - 1}`); }
  const next = { ...top, [ax]: top[ax] + off / 2, [size]: keep };
  const y = p.pos.y;
  g.spawn('slab', { pos: [next.x, y, next.z], scale: [next.w, 1, next.d] });
  if (off) {
    const chip = { ...top, [ax]: top[ax] + Math.sign(off) * (top[size] / 2 + Math.abs(off) / 2), [size]: Math.abs(off) };
    g.spawn('chip', { pos: [chip.x, y, chip.z], scale: [chip.w, 1, chip.d] });
  }
  g.state.top = next;
  g.state.level += 1;
  g.state.score += 1;
  g.emit('placed');
  g.sfx('place');
  // the next block comes in on the other axis, one layer up
  p.data.axis = ax === 'x' ? 'z' : 'x';
  p.scale.set(next.w, 1, next.d);
  p.pos.set(next.x, y + g.tune.layer, next.z);
  p.pos[p.data.axis] -= g.tune.reach;
  p.data.dir = 1;
}
