// What the player reads on screen.
export default function hud(g) {
  g.hud.set('crates', `${g.state.covered}/${g.count('spot')}`);
  g.hud.set('moves', g.state.moves);
}
