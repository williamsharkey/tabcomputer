// What the player reads on screen.
export default function hud(g) {
  g.hud.set('score', g.state.score);
  g.hud.set('coins', g.state.coins);
  g.hud.set('lives', g.state.lives);
}
