// What the player reads on screen.
export default function hud(g) {
  g.hud.set('harvested', g.state.score);
  g.hud.set('gold', g.state.gold);
  g.hud.set('seeds', g.state.seeds);
}
