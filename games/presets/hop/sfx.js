// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  jump: { freq: 'C5', slide: 500, shape: 'square', decay: 0.12, volume: 0.2 },
  coin: { freq: 'E6', slide: 400, shape: 'sine', decay: 0.1, volume: 0.3 },
  hurt: { freq: 180, slide: -120, shape: 'saw', decay: 0.2, volume: 0.3 },
  win: { freq: 'C5', slide: 600, shape: 'square', sustain: 0.2, decay: 0.4, volume: 0.4 },
};
