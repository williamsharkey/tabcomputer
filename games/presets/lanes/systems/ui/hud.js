// What the player reads on screen.
export default function hud(g) {
  g.hud.set('score', g.state.score);
  g.hud.set('m', Math.floor(g.state.distance));
  g.hud.set('lives', g.state.lives);
}
