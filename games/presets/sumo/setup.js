// Level: a round platform over the water, you in the middle, rivals around the rim.
export default function setup(g) {
  g.spawn('platform', { key: 'platform' });
  g.spawn('water', { key: 'water' });
  g.spawn('player', { key: 'player', pos: [0, 0, 0] });
  const n = g.tune.rivals;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.spawn('rival', { key: `rival-${i}`, pos: [Math.sin(a) * 6, 0, Math.cos(a) * 6] });
  }
  g.state.left = n;
}
