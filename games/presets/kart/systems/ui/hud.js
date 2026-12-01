// What the player reads on screen.
export default function hud(g) {
  g.hud.set('lap', `${g.state.lap}/${g.tune.laps}`);
  g.hud.set('gate', `${g.state.next + 1}/${g.tune.gates}`);
  g.hud.set('speed', Math.round(Math.abs(g.player?.data.speed ?? 0) * 3.6));
  g.hud.set('time', Math.floor(g.state.time));
}
