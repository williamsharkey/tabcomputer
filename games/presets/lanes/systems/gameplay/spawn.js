// Every few meters a new row appears far ahead: a barrier in one lane, a coin in another.
export default function spawn(g) {
  if (!g.player || g.over) return;
  const row = Math.floor(g.state.distance / g.tune.rowEvery);
  if (row === g.state.row) return;
  g.state.row = row;
  const z = -g.tune.spawnAhead, w = g.tune.laneWidth;
  const lanes = [-1, 0, 1];
  const bad = g.pick(lanes);
  if (row > 1) g.spawn('barrier', { pos: [bad * w, 0, z] });
  const good = g.pick(lanes.filter((l) => l !== bad));
  g.spawn('token', { pos: [good * w, 0, z] });
  g.emit('row');
  g.spawn('post', { pos: [-2.6 * w, 0, z] });
  g.spawn('post', { pos: [2.6 * w, 0, z] });
}
