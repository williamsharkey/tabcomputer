// Rings and trees fly toward the glider at its forward speed; new ones appear far ahead (on the ground, for a player that can't fly).
export default function spawn(g, dt) {
  const p = g.player;
  if (!p || g.over) { g.each('flying', (e) => e.vel.set(0, 0, 0)); return; }
  const t = g.tune;
  g.state.distance += t.forwardSpeed * dt;
  g.each('flying', (e) => { e.vel.set(0, 0, t.forwardSpeed); if (e.pos.z > 15) g.remove(e); });
  const row = Math.floor(g.state.distance / t.ringEvery);
  if (row === g.state.row) return;
  g.state.row = row;
  const z = -t.ahead;
  g.emit('newring');
  const x = g.random(-t.side + 2, t.side - 2);
  g.spawn('ring', { pos: [x, p.data.glider ? g.random(t.minHeight + 1, t.maxHeight) : t.ringRadius, z] });
  g.spawn('tree', { pos: [g.pick([-1, 1]) * g.random(t.side + 3, t.side + 20), 0, z + g.random(-10, 10)] });
}
