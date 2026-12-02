// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  // Putt's player is the ball; in a game with another player, a golf ball of its own is spawned (swing.js)
  player: { tags: ['player', 'golfball'], radius: 0.25, parts: [{ shape: 'sphere', size: [0.5], color: 2, at: [0, 0.25, 0] }] },
  golfball: { tags: ['golfball'], radius: 0.25, parts: [{ shape: 'sphere', size: [0.5], color: 2, at: [0, 0.25, 0] }] },
  arrow: { tags: ['arrow'], parts: [{ shape: 'box', size: [0.12, 0.05, 1], color: 3, emissive: 3, at: [0, 0.05, 0.9] }, { shape: 'cone', size: [0.35, 0.4], color: 3, at: [0, 0.05, 1.5], rot: [1.57, 0, 0] }] },
  cup: { tags: ['goal'], radius: 0.45, parts: [
    { shape: 'cylinder', size: [0.9, 0.04], color: 5, at: [0, 0.01, 0] },
    { shape: 'cylinder', size: [0.05, 2], color: 2, at: [0, 1, 0] },
    { shape: 'box', size: [0.7, 0.4, 0.04], color: 4, at: [0.35, 1.8, 0] },
  ] },
  bumper: { tags: ['solid'], radius: 0.8, parts: [{ shape: 'cylinder', size: [1.6, 0.6], color: 4, at: [0, 0.3, 0] }] },
  rail: { tags: ['rail'], parts: [{ shape: 'box', size: [1, 0.5, 1], color: 1, at: [0, 0.25, 0] }] },
  green: { tags: ['ground'], parts: [{ shape: 'plane', size: [20, 28], color: 0 }, { shape: 'plane', size: [60, 60], color: 1, at: [0, -0.02, 0] }] },
};
