// What the player reads on screen.
export default function hud(g) {
  g.hud.set('ore', `${g.state.ore}/${g.state.ore + g.count('ore')}`);
  g.hud.set('stone', g.state.stone);
}
