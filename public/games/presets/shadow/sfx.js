// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  spotted: { freq: 'A5', slide: 200, shape: 'square', decay: 0.15, volume: 0.3 },
  caught: { freq: 300, slide: -250, shape: 'saw', sustain: 0.3, decay: 0.5, volume: 0.4 },
  gem: { freq: 'E6', slide: 400, shape: 'sine', decay: 0.1, volume: 0.25 },
  win: { freq: 'C5', slide: 600, shape: 'tri', sustain: 0.2, decay: 0.4, volume: 0.4 },
};
