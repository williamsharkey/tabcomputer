// A fighter past the rim falls into the water. A rival falling is a point; you falling ends the game.
export default function edge(g, dt) {
  g.each('fighter', (f) => {
    if (!f.data.falling && f.pos.len2d() > g.tune.radius) {
      f.data.falling = true;
      g.sfx('splash');
      if (f.has('player')) g.end('you fell in');
      else if (!g.over) { g.state.score += 1; g.state.left -= 1; g.emit('out', f); if (g.state.left === 0 && !g.over) { g.sfx('win'); g.end('last one standing'); } }
    }
    if (!f.data.falling) return;
    if (f.pos.y < -6) { f.vel.set(0, 0, 0); if (!f.has('player')) g.remove(f); return; }
    f.vel.y -= g.tune.fallSpeed * dt;
  });
}
