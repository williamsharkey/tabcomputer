// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  step: { freq: 300, shape: 'tri', decay: 0.03, volume: 0.1 },
  push: { freq: 90, shape: 'noise', decay: 0.1, volume: 0.25 },
  click: { freq: 'E6', slide: 200, shape: 'square', decay: 0.1, volume: 0.25 },
  reset: { freq: 'C5', slide: -400, shape: 'saw', decay: 0.2, volume: 0.25 },
  win: { freq: 'C5', slide: 600, shape: 'square', sustain: 0.2, decay: 0.4, volume: 0.4 },
};
