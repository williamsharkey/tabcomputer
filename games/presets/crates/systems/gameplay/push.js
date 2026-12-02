// Walk into a crate to push it one cell, if the cell beyond is free; a crate that can't move blocks you. Works for grid steps and free walking.
export default function push(g) {
  const p = g.player;
  if (!p || g.over) return;
  const [fx, fz] = p.data.crateFrom ?? [p.pos.x, p.pos.z];
  const mx = p.pos.x - fx, mz = p.pos.z - fz;
  for (const c of g.touching(p, 'crate')) {
    const ox = c.pos.x - p.pos.x, oz = c.pos.z - p.pos.z;
    const onTop = Math.abs(ox) < 0.01 && Math.abs(oz) < 0.01; // a grid step lands on the crate's cell
    // the push goes along the side you come from (on the crate's cell: the way you stepped), never toward you
    const [ax, az] = onTop ? [mx, mz] : [ox, oz];
    const [dx, dz] = Math.abs(ax) >= Math.abs(az) ? [Math.sign(ax), 0] : [0, Math.sign(az)];
    if (!dx && !dz) continue;
    if (!onTop && dx * mx + dz * mz <= 0) continue; // walking past or away is not pushing
    const x = c.pos.x + dx, z = c.pos.z + dz;
    const blocked = g.all('shelf').some((s) => s.pos.x === x && s.pos.z === z)
      || g.all('solid').some((s) => Math.abs(s.pos.x - x) < (s.scale.x + 1) / 2 - 0.05 && Math.abs(s.pos.z - z) < (s.scale.z + 1) / 2 - 0.05)
      || g.all('crate').some((o) => o !== c && o.pos.x === x && o.pos.z === z);
    if (blocked) {
      // it doesn't budge: a step onto it is undone, a walker is held off it
      if (onTop) { p.pos.set(fx, p.pos.y, fz); g.state.moves = Math.max(0, g.state.moves - 1); }
      else if (dx) p.pos.x = c.pos.x - dx * (c.radius + p.radius); else p.pos.z = c.pos.z - dz * (c.radius + p.radius);
      continue;
    }
    c.pos.set(x, c.pos.y, z);
    g.state.pushes += 1;
    g.emit('push', c);
    g.sfx('push');
  }
  p.data.crateFrom = [p.pos.x, p.pos.z];
}
