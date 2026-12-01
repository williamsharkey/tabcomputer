export default {
  shoot: { freq: 880, slide: -400, shape: 'square', decay: 0.07, volume: 0.15 },
  hit: { freq: 300, shape: 'noise', decay: 0.05, volume: 0.25 },
  kill: { freq: 200, slide: -150, shape: 'saw', decay: 0.15, volume: 0.3 },
  gem: { freq: 'E6', slide: 500, shape: 'sine', decay: 0.1, volume: 0.25 },
  hurt: { freq: 140, shape: 'square', decay: 0.1, volume: 0.3 },
  dead: { freq: 220, slide: -200, shape: 'saw', sustain: 0.3, decay: 0.6, volume: 0.4 },
};
