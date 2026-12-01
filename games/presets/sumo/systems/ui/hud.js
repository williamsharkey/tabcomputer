// What the player reads on screen.
export default function hud(g) {
  g.hud.set('knocked out', g.state.score);
  g.hud.set('rivals left', g.state.left);
}
