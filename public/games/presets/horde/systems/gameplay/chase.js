// Every enemy walks toward the player.
export default function chase(g) {
  const p = g.player;
  g.each('enemy', (e) => {
    if (!p || g.over) { e.vel.set(0, 0, 0); return; }
    const to = p.pos.clone().sub(e.pos); to.y = 0; to.norm();
    const speed = (e.data.speed ?? g.tune.enemySpeed) * (1 + 0.1 * (g.state.wave - 1));
    e.vel.set(to.x * speed, 0, to.z * speed);
    e.rot.y = Math.atan2(to.x, to.z);
  });
}
