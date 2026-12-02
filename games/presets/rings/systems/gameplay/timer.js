// The clock runs down; at zero the flight is over.
export default function timer(g, dt) {
  g.hud.set('time', Math.ceil(g.state.time)); // here, not in the HUD system: a combined game keeps one clock (the base's), and its time with it
  if (g.over) return;
  g.state.time = Math.max(0, g.state.time - dt);
  if (g.state.time === 0) g.end(`${g.state.score} rings`);
}
