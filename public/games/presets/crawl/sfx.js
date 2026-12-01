// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  key: { freq: 'G5', slide: 600, shape: 'tri', decay: 0.25, volume: 0.35 },
  coin: { freq: 'E6', slide: 400, shape: 'sine', decay: 0.1, volume: 0.3 },
  door: { freq: 90, slide: -40, shape: 'saw', sustain: 0.2, decay: 0.4, volume: 0.35 },
  win: { freq: 'C5', slide: 600, shape: 'square', sustain: 0.2, decay: 0.5, volume: 0.4 },
};
