// What the player reads on screen.
export default function hud(g) {
  g.hud.set('rings', g.state.score);
  g.hud.set('time', Math.ceil(g.state.time));
  g.hud.set('missed', g.state.missed);
}
