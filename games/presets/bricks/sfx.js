// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  serve: { freq: 'G4', slide: 200, shape: 'square', decay: 0.1, volume: 0.2 },
  paddle: { freq: 'C5', shape: 'square', decay: 0.06, volume: 0.25 },
  wall: { freq: 'G4', shape: 'square', decay: 0.04, volume: 0.15 },
  brick: { freq: 'E5', slide: 300, shape: 'square', decay: 0.08, volume: 0.25 },
  lost: { freq: 220, slide: -180, shape: 'saw', decay: 0.4, volume: 0.35 },
  win: { freq: 'C5', slide: 600, shape: 'square', sustain: 0.2, decay: 0.4, volume: 0.4 },
};
