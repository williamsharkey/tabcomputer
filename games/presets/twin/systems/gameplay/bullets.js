// Bullets hurt the drone they hit; old bullets vanish. A destroyed drone is a point.
export default function bullets(g) {
  g.each('projectile', (b) => {
    if (b.age > g.tune.bulletLife) return g.remove(b);
    const hit = g.touching(b, 'enemy')[0];
    if (!hit) return;
    g.remove(b);
    hit.data.hp -= 1;
    if (hit.data.hp > 0) return g.sfx('hit');
    g.remove(hit);
    g.state.score += 1;
    g.emit('kill', hit);
    g.sfx('kill');
  });
}
