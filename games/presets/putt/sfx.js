// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  hit: { freq: 800, shape: 'noise', decay: 0.05, volume: 0.3 },
  bonk: { freq: 'A3', shape: 'tri', decay: 0.08, volume: 0.25 },
  sunk: { freq: 'G5', slide: -300, shape: 'sine', sustain: 0.1, decay: 0.4, volume: 0.4 },
};
