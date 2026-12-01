// Bolts hurt the creep they hit; a dead creep is a point and some gold.
export default function bolts(g) {
  g.each('projectile', (b) => {
    if (b.age > 1) return g.remove(b);
    const hit = g.touching(b, 'enemy')[0];
    if (!hit) return;
    g.remove(b);
    hit.data.hp -= 1;
    if (hit.data.hp > 0) return;
    g.remove(hit);
    g.state.score += 1;
    g.state.gold += g.tune.killGold;
    g.emit('kill', hit);
    g.sfx('kill');
  });
}
