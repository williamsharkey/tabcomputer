// When the player is not Stack's sliding block (a combined game), a block of its own slides back and forth over the tower.
export default function crane(g) {
  const p = g.player, top = g.state.top;
  if (!p || p.data.axis || !top) return; // Stack's own block slides itself (move/slide.js)
  let b = g.first('slider');
  if (!b) {
    b = g.spawn('slider', { pos: [top.x - g.tune.reach, g.tune.layer * g.state.level, top.z], scale: [top.w, 1, top.d], data: { axis: 'x', dir: 1 } });
    g.emit('newblock');
  }
  if (g.over) { b.vel.set(0, 0, 0); return; }
  const ax = b.data.axis, off = b.pos[ax] - top[ax];
  if (Math.abs(off) > g.tune.reach) b.data.dir = -Math.sign(off);
  const v = b.data.dir * (g.tune.slideSpeed + g.state.level * g.tune.speedGain);
  b.vel.set(ax === 'x' ? v : 0, 0, ax === 'z' ? v : 0);
}
