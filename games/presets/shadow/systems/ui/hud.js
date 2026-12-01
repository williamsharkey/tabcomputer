// What the player reads on screen.
export default function hud(g) {
  g.hud.set('score', g.state.score);
  g.hud.set('alarm', `${Math.round(g.state.alarm * 100)}%`);
  g.hud.set('seen', g.state.seen ? 'YES' : 'no');
}
