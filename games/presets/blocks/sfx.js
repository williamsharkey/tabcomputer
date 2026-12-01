// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  dig: { freq: 220, shape: 'noise', decay: 0.08, volume: 0.3 },
  place: { freq: 160, shape: 'square', decay: 0.06, volume: 0.25 },
  ore: { freq: 'A5', slide: 500, shape: 'tri', decay: 0.2, volume: 0.3 },
  win: { freq: 'C5', slide: 600, shape: 'square', sustain: 0.2, decay: 0.4, volume: 0.4 },
};
