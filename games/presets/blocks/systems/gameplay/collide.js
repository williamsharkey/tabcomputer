// Blocks are solid cubes: push the player out along the shallower side.
export default function collide(g) {
  const p = g.player;
  if (!p) return;
  const half = 0.5 + p.radius;
  let hit = false;
  g.each('block', (b) => {
    if (b.data.level > 0) return;
    const dx = p.pos.x - b.pos.x, dz = p.pos.z - b.pos.z;
    const ox = half - Math.abs(dx), oz = half - Math.abs(dz);
    if (ox <= 0 || oz <= 0) return;
    if (ox < oz) p.pos.x += Math.sign(dx) * ox; else p.pos.z += Math.sign(dz) * oz;
    hit = true;
  });
  if (hit && !p.data.onBlock) g.emit('blocked'); // walking into a block (once, not every step you lean on it)
  p.data.onBlock = hit;
}
