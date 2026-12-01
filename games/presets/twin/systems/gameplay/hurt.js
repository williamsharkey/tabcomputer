// Drones touching the player drain its hp; at 0 the game is over.
export default function hurt(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  const n = g.touching(p, 'enemy').length;
  if (!n) return;
  g.state.hp = Math.max(0, g.state.hp - n * g.tune.touchDamage * dt);
  if (Math.floor(g.t * 4) !== Math.floor((g.t - dt) * 4)) g.sfx('hurt');
  if (g.state.hp === 0) { g.sfx('dead'); g.end('destroyed'); }
}
