// What the player reads on screen.
export default function hud(g) {
  g.hud.set('score', g.state.score);
  g.hud.set('combo', g.state.combo);
  g.hud.set('misses', `${g.state.misses}/${g.tune.maxMisses}`);
}
