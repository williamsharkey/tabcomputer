// The move keys steer the glider left/right and up/down. (It stays at z = 0; the world flies past.)
export default function glide(g) {
  const p = g.player;
  if (!p) return;
  if (g.over) { p.vel.set(0, 0, 0); return; }
  const t = g.tune, ax = g.input.axis('move');
  p.vel.set(ax.x * t.steerSpeed, ax.y * t.climbSpeed, 0);
  p.rot.z = ax.x * 0.5;
  p.rot.x = -ax.y * 0.3;
  p.pos.x = Math.max(-t.side, Math.min(t.side, p.pos.x));
  p.pos.y = Math.max(t.minHeight, Math.min(t.maxHeight, p.pos.y));
}
