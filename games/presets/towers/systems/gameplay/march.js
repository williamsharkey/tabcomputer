// Creeps walk from waypoint to waypoint; one that reaches the end hurts the base.
export default function march(g) {
  const last = g.count('waypoint') - 1;
  g.each('enemy', (c) => {
    if (g.over) { c.vel.set(0, 0, 0); return; }
    const wp = g.all('waypoint').find((w) => w.data.index === c.data.wp);
    if (!wp) return;
    const to = wp.pos.clone().sub(c.pos); to.y = 0;
    if (to.len() < 0.3) {
      if (c.data.wp < last) { c.data.wp += 1; return; }
      g.remove(c);
      g.state.base -= 1;
      g.sfx('leak');
      g.emit('leak');
      if (g.state.base <= 0) g.end('the base fell');
      return;
    }
    to.norm();
    c.vel.set(to.x * g.tune.creepSpeed, 0, to.z * g.tune.creepSpeed);
  });
}
