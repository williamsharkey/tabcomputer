// What the player reads on screen.
export default function hud(g) {
  g.hud.set('penned', `${g.state.score}/${g.count('sheep')}`);
}
