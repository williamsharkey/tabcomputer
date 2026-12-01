// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  plant: { freq: 200, shape: 'noise', decay: 0.08, volume: 0.25 },
  ripe: { freq: 'G5', shape: 'sine', decay: 0.15, volume: 0.15 },
  harvest: { freq: 'C6', slide: 300, shape: 'tri', decay: 0.15, volume: 0.3 },
  buy: { freq: 'E5', slide: 400, shape: 'square', decay: 0.15, volume: 0.25 },
  no: { freq: 110, shape: 'square', decay: 0.1, volume: 0.15 },
};
