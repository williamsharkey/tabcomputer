// Tires (anything solid) push the kart out and slow it down.
export default function bump(g) {
  const p = g.player;
  if (!p) return;
  const hit = g.touching(p, 'solid');
  for (const s of hit) {
    const away = p.pos.clone().sub(s.pos); away.y = 0; away.norm();
    p.pos.add(away, g.tune.bumpPush);
    // the kart keeps its speed in data; another game's player just moves by velocity
    if (typeof p.data.speed === 'number') p.data.speed *= g.tune.bumpSlow; else p.vel.scale(g.tune.bumpSlow);
  }
  if (hit.length && !p.data.bumping) { g.sfx('bump'); g.emit('tire'); }
  p.data.bumping = hit.length > 0;
}
