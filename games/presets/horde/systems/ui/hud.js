// What the player reads on screen.
export default function hud(g) {
  g.hud.set('score', g.state.score);
  g.hud.set('hp', Math.ceil(g.state.hp));
  g.hud.set('wave', g.state.wave);
}
