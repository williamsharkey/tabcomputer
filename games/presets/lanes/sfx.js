// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  swish: { freq: 600, slide: 300, shape: 'noise', decay: 0.06, volume: 0.15 },
  jump: { freq: 'C5', slide: 500, shape: 'square', decay: 0.12, volume: 0.2 },
  coin: { freq: 'E6', slide: 400, shape: 'sine', decay: 0.1, volume: 0.3 },
  crash: { freq: 120, slide: -80, shape: 'noise', sustain: 0.1, decay: 0.3, volume: 0.4 },
};
