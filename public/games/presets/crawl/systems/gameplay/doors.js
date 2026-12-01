// Walk up to a door with a key and it opens (the key is used up).
export default function doors(g) {
  const p = g.player;
  if (!p || g.over || g.state.keys < 1) return;
  const door = g.nearest(p, 'door', g.tune.cell / 2 + p.radius + 0.1);
  if (!door) return;
  g.remove(door);
  g.state.keys -= 1;
  g.emit('door');
  g.sfx('door');
}
