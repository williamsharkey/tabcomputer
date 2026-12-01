// What the player reads on screen.
export default function hud(g) {
  g.hud.set('score', g.state.score);
  g.hud.set('gold', g.state.gold);
  g.hud.set('base', g.state.base);
  g.hud.set('wave', g.state.wave);
}
