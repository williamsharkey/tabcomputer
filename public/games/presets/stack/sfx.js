// Sound: each effect is a few numbers. shape: square, sine, saw, tri or noise.
export default {
  place: { freq: 'C5', shape: 'tri', decay: 0.12, volume: 0.3 },
  perfect: { freq: 'C6', slide: 500, shape: 'sine', decay: 0.2, volume: 0.3 },
  miss: { freq: 200, slide: -150, shape: 'saw', sustain: 0.2, decay: 0.5, volume: 0.35 },
};
