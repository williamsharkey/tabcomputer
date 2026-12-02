// Drop drops the sliding block: the part over the tower stays, the overhang falls off as a chip. A miss ends the game (topples the tower, when the block isn't you).
export default function drop(g) {
  g.each('chip', (c) => { if (c.age > g.tune.chipLife) g.remove(c); });
  const p = g.player;
  if (!p || g.over || !g.input.pressed('drop') || !g.state.top) return;
  // Stack's own player slides with an axis; in a combined game it is the block crane.js slides
  const s = p.data.axis ? p : g.first('slider');
  if (!s?.data.axis) return;
  const top = g.state.top, ax = s.data.axis, size = ax === 'x' ? 'w' : 'd';
  let off = s.pos[ax] - top[ax];
  if (Math.abs(off) < g.tune.perfect) { off = 0; g.state.score += g.tune.perfectBonus; g.sfx('perfect'); g.emit('exact'); }
  const keep = top[size] - Math.abs(off);
  if (keep <= 0) {
    g.sfx('miss');
    g.emit('missed');
    if (s === p) { p.gravity = g.tune.fall; return g.end(`tower of ${g.state.level - 1}`); }
    // not the player's own life: the tower topples (its slabs fall as chips) and a new one starts on the first slab
    g.each('slab', (e) => { if (e.data.placed) { g.remove(e); g.spawn('chip', { pos: e.pos.toArray(), scale: e.scale.toArray() }); } });
    g.state.top = { x: 0, z: 0, w: g.tune.size, d: g.tune.size };
    g.state.level = 1;
    g.remove(s);
    g.emit('toppled');
    return;
  }
  const next = { ...top, [ax]: top[ax] + off / 2, [size]: keep };
  const y = s.pos.y;
  g.spawn('slab', { pos: [next.x, y, next.z], scale: [next.w, 1, next.d], data: { placed: true } });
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
  s.data.axis = ax === 'x' ? 'z' : 'x';
  s.scale.set(next.w, 1, next.d);
  s.pos.set(next.x, y + g.tune.layer, next.z);
  s.pos[s.data.axis] -= g.tune.reach;
  s.data.dir = 1;
}
