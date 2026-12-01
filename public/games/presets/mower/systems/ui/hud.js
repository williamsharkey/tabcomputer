// What the player reads on screen.
export default function hud(g) {
  g.hud.set('score', g.state.score);
  g.hud.set('grass', g.count('grass'));
  g.hud.set('time', Math.ceil(g.state.time));
}
