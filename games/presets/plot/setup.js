// Level: a field with a 4 x 3 patch of soil and a seed stall.
export default function setup(g) {
  g.spawn('field', { key: 'field' });
  for (let x = 0; x < 4; x++) {
    for (let z = 0; z < 3; z++) g.spawn('soil', { key: `soil-${x}-${z}`, pos: [-3 + x * 2, 0, -2 + z * 2] });
  }
  g.spawn('stall', { key: 'stall', pos: [7, 0, 0] });
  g.spawn('player', { key: 'player', pos: [0, 0, 5] });
  g.state.seeds = g.tune.startSeeds;
}
