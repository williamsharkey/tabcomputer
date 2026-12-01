// Drones fly straight at the player.
export default function chase(g) {
  const p = g.player;
  g.each('enemy', (e) => {
    if (!p || g.over) { e.vel.set(0, 0, 0); return; }
    const to = p.pos.clone().sub(e.pos); to.y = 0; to.norm();
    e.vel.set(to.x * g.tune.enemySpeed, 0, to.z * g.tune.enemySpeed);
  });
}
