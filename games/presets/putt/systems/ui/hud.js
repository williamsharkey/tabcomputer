// What the player reads on screen.
export default function hud(g) {
  g.hud.set('hole', g.state.hole);
  g.hud.set('strokes', g.state.strokes);
  g.hud.set('power', Math.round(g.state.power));
}
