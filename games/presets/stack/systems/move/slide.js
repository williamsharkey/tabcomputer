// The block slides back and forth across the tower, faster every level.
export default function slide(g) {
  const p = g.player;
  if (!p) return;
  if (g.over) { p.vel.set(0, 0, 0); return; }
  const { axis } = p.data, top = g.state.top;
  const center = axis === 'x' ? top.x : top.z;
  const off = p.pos[axis] - center;
  if (Math.abs(off) > g.tune.reach) p.data.dir = -Math.sign(off);
  const v = p.data.dir * (g.tune.slideSpeed + g.state.level * g.tune.speedGain);
  p.vel.set(axis === 'x' ? v : 0, 0, axis === 'z' ? v : 0);
}
