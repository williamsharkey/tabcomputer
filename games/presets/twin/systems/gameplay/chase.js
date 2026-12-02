// Drones fly straight at the player; one that reaches the player has caught it.
export default function chase(g) {
  const p = g.player;
  g.each('enemy', (e) => {
    if (!p || g.over) { e.vel.set(0, 0, 0); return; }
    const to = p.pos.clone().sub(e.pos); to.y = 0; to.norm();
    e.vel.set(to.x * g.tune.enemySpeed, 0, to.z * g.tune.enemySpeed);
    const at = e.pos.dist2d(p.pos) <= e.radius + p.radius;
    if (at && !e.data.caught) g.emit('caught', e);
    e.data.caught = at;
  });
}
