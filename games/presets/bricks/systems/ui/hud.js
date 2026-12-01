// What the player reads on screen.
export default function hud(g) {
  g.hud.set('score', g.state.score);
  g.hud.set('balls', g.state.lives);
  g.hud.set('bricks', g.count('brick'));
}
