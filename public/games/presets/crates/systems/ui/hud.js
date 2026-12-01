// What the player reads on screen.
export default function hud(g) {
  g.hud.set('crates', `${g.state.score}/${g.count('pad')}`);
  g.hud.set('moves', g.state.moves);
}
