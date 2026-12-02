// Walls and doors (anything solid) are squares their radius across from the middle: push the player out along the shallower side.
export default function walls(g) {
  const p = g.player;
  if (!p) return;
  let hit = false;
  g.each('solid', (w) => {
    const half = w.radius + p.radius;
    const dx = p.pos.x - w.pos.x, dz = p.pos.z - w.pos.z;
    const ox = half - Math.abs(dx), oz = half - Math.abs(dz);
    if (ox <= 0 || oz <= 0) return;
    if (ox < oz) p.pos.x += Math.sign(dx) * ox; else p.pos.z += Math.sign(dz) * oz;
    hit = true;
  });
  if (hit && !p.data.atWall) g.emit('wall'); // walking into a wall (once, not every step you lean on it)
  p.data.atWall = hit;
}
