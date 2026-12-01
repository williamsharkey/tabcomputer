// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  dash: { freq: 400, slide: 300, shape: 'noise', decay: 0.1, volume: 0.2 },
  bump: { freq: 'C3', slide: -60, shape: 'square', decay: 0.1, volume: 0.3 },
  splash: { freq: 500, slide: -400, shape: 'noise', sustain: 0.1, decay: 0.4, volume: 0.35 },
  win: { freq: 'C5', slide: 600, shape: 'square', sustain: 0.2, decay: 0.4, volume: 0.4 },
};
