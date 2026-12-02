// Drive through the next gate (only the next one stays tagged goal); after the last one a lap is done.
export default function gates(g, dt) {
  const p = g.player;
  if (!p || g.over) return;
  g.state.time += dt;
  let next = null;
  g.each('gate', (e) => {
    const on = e.data.index === g.state.next;
    if (on) { next = e; e.tags.add('goal'); } else e.tags.delete('goal');
    // the next gate is big and pulses; the others are small, so you can see where to go
    const k = on ? 1.1 + 0.1 * Math.sin(g.t * 6) : 0.5;
    e.scale.set(k, k, k);
  });
  if (!next || p.pos.dist2d(next.pos) > g.tune.gateRadius) return;
  g.state.score += 1;
  g.state.next = (g.state.next + 1) % g.tune.gates;
  g.emit('gate');
  g.sfx('gate');
  if (g.state.next !== 0) return;
  g.sfx('lap');
  g.emit('lap');
  if (g.state.lap >= g.tune.laps) return g.end(`finished in ${Math.round(g.state.time)} s`);
  g.state.lap += 1;
  g.hud.message(`LAP ${g.state.lap}`, 2, g.t);
}
