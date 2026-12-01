// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  build: { freq: 'C4', slide: 300, shape: 'square', sustain: 0.05, decay: 0.2, volume: 0.3 },
  no: { freq: 110, shape: 'square', decay: 0.1, volume: 0.15 },
  shoot: { freq: 900, slide: -500, shape: 'tri', decay: 0.06, volume: 0.12 },
  kill: { freq: 'E6', slide: 300, shape: 'sine', decay: 0.1, volume: 0.25 },
  leak: { freq: 160, slide: -100, shape: 'saw', decay: 0.3, volume: 0.35 },
};
