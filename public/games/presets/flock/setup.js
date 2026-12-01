// Level: a fenced meadow with the pen behind a gap in the top fence; sheep in the middle, the dog below.
export default function setup(g) {
  const { fieldX: fx, fieldZ: fz, penHalf: ph, penDepth: pd } = g.tune;
  g.spawn('meadow', { key: 'meadow', pos: [0, 0, -2] });
  g.spawn('pen', { key: 'pen', pos: [0, 0, -fz - pd / 2] });
  const side = (fx - ph) / 2;
  g.spawn('fence', { key: 'fence-top-left', pos: [-ph - side, 0, -fz], scale: [fx - ph, 1, 0.3] });
  g.spawn('fence', { key: 'fence-top-right', pos: [ph + side, 0, -fz], scale: [fx - ph, 1, 0.3] });
  g.spawn('fence', { key: 'fence-pen-left', pos: [-ph, 0, -fz - pd / 2], scale: [0.3, 1, pd] });
  g.spawn('fence', { key: 'fence-pen-right', pos: [ph, 0, -fz - pd / 2], scale: [0.3, 1, pd] });
  g.spawn('fence', { key: 'fence-pen-back', pos: [0, 0, -fz - pd], scale: [2 * ph, 1, 0.3] });
  for (let i = 0; i < g.tune.sheep; i++) {
    g.spawn('sheep', { key: `sheep-${i}`, pos: [((i % 4) - 1.5) * 2.5, 0, Math.floor(i / 4) * 2.5 - 2] });
  }
  g.spawn('player', { key: 'player', pos: [0, 0, fz - 2], rot: [0, Math.PI, 0] });
  g.state.time = g.tune.time;
}
