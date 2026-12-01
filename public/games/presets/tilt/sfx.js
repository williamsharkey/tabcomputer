// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  clack: { freq: 'E4', shape: 'tri', decay: 0.05, volume: 0.2 },
  gem: { freq: 'E6', slide: 400, shape: 'sine', decay: 0.1, volume: 0.25 },
  fall: { freq: 400, slide: -350, shape: 'sine', sustain: 0.1, decay: 0.4, volume: 0.35 },
  win: { freq: 'C5', slide: 600, shape: 'square', sustain: 0.2, decay: 0.4, volume: 0.4 },
};
