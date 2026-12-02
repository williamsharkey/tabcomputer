// Grid steps: hold a direction to walk one cell at a time; shelves and anything solid stop you. (Pushing crates is gameplay/push.js.)
export default function step(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  const ax = g.input.axis('move');
  if (Math.abs(ax.x) < 0.5 && Math.abs(ax.y) < 0.5) { p.data.wait = 0; return; }
  p.data.wait = (p.data.wait ?? 0) - dt;
  if (p.data.wait > 0) return;
  p.data.wait = g.tune.stepTime;
  const [dx, dz] = Math.abs(ax.x) >= Math.abs(ax.y) ? [Math.sign(ax.x), 0] : [0, -Math.sign(ax.y)];
  p.rot.y = Math.atan2(dx, dz);
  const x = p.pos.x + dx, z = p.pos.z + dz;
  if ([...g.all('shelf'), ...g.all('solid')].some((e) => e.pos.x === x && e.pos.z === z)) return;
  p.pos.set(x, 0, z);
  g.state.moves += 1;
  g.sfx('step');
}
