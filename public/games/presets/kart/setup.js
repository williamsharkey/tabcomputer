// Level: gates around an oval (in order), a ring of tires in the middle.
export default function setup(g) {
  const { trackX, trackZ, gates } = g.tune;
  g.spawn('road', { key: 'road' });
  for (let i = 0; i < gates; i++) {
    const a = (i / gates) * Math.PI * 2;
    // gate i faces along the track (its tangent)
    g.spawn('gate', { key: `gate-${i}`, pos: [Math.sin(a) * trackX, 0, -Math.cos(a) * trackZ], rot: [0, Math.atan2(Math.cos(a) * trackX, Math.sin(a) * trackZ), 0], data: { index: i } });
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.spawn('tire', { key: `tire-${i}`, pos: [Math.sin(a) * (trackX - 8), 0, Math.cos(a) * (trackZ - 7)] });
  }
  g.spawn('player', { key: 'player', pos: [-4, 0, -trackZ], rot: [0, 1.57, 0] });
}
