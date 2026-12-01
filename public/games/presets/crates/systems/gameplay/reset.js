// Hold reset for a moment to put the player and every crate back where they started.
export default function reset(g, dt) {
  if (g.over) return;
  g.state.resetClock = g.input.held('reset') ? (g.state.resetClock ?? 0) + dt : 0;
  if (g.state.resetClock < g.tune.resetHold) return;
  g.state.resetClock = 0;
  for (const e of [g.player, ...g.all('crate')]) if (e?.data.home) e.pos.set(e.data.home[0], 0, e.data.home[1]);
  g.state.moves = 0; g.state.pushes = 0;
  g.emit('reset');
  g.sfx('reset');
  g.hud.message('RESET', 1, g.t);
}
