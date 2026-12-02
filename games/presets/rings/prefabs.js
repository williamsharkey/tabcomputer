// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.6, data: { glider: true }, parts: [
    { shape: 'box', size: [3, 0.08, 0.7], color: 3, at: [0, 0, 0] },
    { shape: 'capsule', size: [0.3, 1.4], color: 2, at: [0, 0, 0], rot: [1.57, 0, 0] },
    { shape: 'box', size: [1, 0.06, 0.3], color: 3, at: [0, 0.05, -0.7] },
  ] },
  ring: { tags: ['pickup', 'flying'], radius: 1.7, parts: [{ shape: 'torus', size: [3.4, 0.25], color: 6, emissive: 6 }] },
  tree: { tags: ['flying'], parts: [{ shape: 'cone', size: [2, 5], color: 1, at: [0, 2.5, 0] }] },
  ground: { tags: ['ground'], parts: [{ shape: 'plane', size: [120, 400], color: 0 }] },
};
