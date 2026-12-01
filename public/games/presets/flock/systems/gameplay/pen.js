// A sheep that walks into the pen is penned (it stays, the dog no longer scares it). All penned wins.
export default function pen(g) {
  if (g.over) return;
  g.each('loose', (s) => {
    if (s.pos.z > -g.tune.fieldZ - s.radius) return;
    s.data.penned = true;
    s.tags.delete('loose');
    g.state.score += 1;
    g.emit('penned', s);
    g.sfx('baa');
  });
  if (g.count('loose') === 0) { g.sfx('win'); g.end('all penned'); }
}
