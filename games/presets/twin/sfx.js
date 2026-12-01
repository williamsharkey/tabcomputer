// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  shoot: { freq: 1200, slide: -600, shape: 'square', decay: 0.05, volume: 0.12 },
  hit: { freq: 400, shape: 'noise', decay: 0.04, volume: 0.2 },
  kill: { freq: 300, slide: -250, shape: 'saw', decay: 0.18, volume: 0.3 },
  hurt: { freq: 130, shape: 'square', decay: 0.1, volume: 0.3 },
  dead: { freq: 200, slide: -180, shape: 'saw', sustain: 0.3, decay: 0.6, volume: 0.4 },
};
