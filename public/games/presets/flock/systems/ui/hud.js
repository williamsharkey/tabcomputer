// What the player reads on screen.
export default function hud(g) {
  g.hud.set('penned', `${g.state.score}/${g.count('sheep')}`);
  g.hud.set('time', Math.ceil(g.state.time));
}
