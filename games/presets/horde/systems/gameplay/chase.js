// Every enemy walks toward the player, a bit faster each wave; one that reaches the player has caught it.
export default function chase(g) {
  const p = g.player;
  g.each('enemy', (e) => {
    if (!p || g.over) { e.vel.set(0, 0, 0); return; }
    const to = p.pos.clone().sub(e.pos); to.y = 0; to.norm();
    const speed = (e.data.speed ?? g.tune.enemySpeed) * (1 + g.tune.waveSpeedUp * ((g.state.wave ?? 1) - 1));
    e.vel.set(to.x * speed, 0, to.z * speed);
    e.rot.y = Math.atan2(to.x, to.z);
    const at = e.pos.dist2d(p.pos) <= e.radius + p.radius;
    if (at && !e.data.caught) g.emit('caught', e);
    e.data.caught = at;
  });
}
