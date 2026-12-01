// Tires push the kart out and slow it down.
export default function bump(g) {
  const p = g.player;
  if (!p) return;
  for (const s of g.touching(p, 'solid')) {
    const away = p.pos.clone().sub(s.pos); away.y = 0; away.norm();
    p.pos.add(away, 0.15);
    p.data.speed *= 0.5;
    g.sfx('bump');
  }
}
