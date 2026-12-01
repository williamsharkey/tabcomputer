// The clock runs down; at zero the flight is over.
export default function timer(g, dt) {
  if (g.over) return;
  g.state.time = Math.max(0, g.state.time - dt);
  if (g.state.time === 0) g.end(`${g.state.score} rings`);
}
