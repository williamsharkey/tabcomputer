// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.45, parts: [
    { shape: 'capsule', size: [0.7, 1.2], color: 3, at: [0, 0.6, 0] },
    { shape: 'box', size: [0.4, 0.15, 0.3], color: 2, at: [0, 0.95, 0.3] },
  ] },
  platform: { tags: ['solid'], parts: [{ shape: 'box', size: [1, 0.6, 2], color: 1, at: [0, -0.3, 0] }] },
  coin: { tags: ['pickup'], radius: 0.4, parts: [{ shape: 'cylinder', size: [0.6, 0.1], color: 6, emissive: 6, at: [0, 0.5, 0], rot: [1.57, 0, 0] }] },
  spikes: { tags: ['hazard'], radius: 0.5, parts: [{ shape: 'cone', size: [0.5, 0.6], color: 4, at: [0, 0.3, 0] }] },
  flag: { tags: ['goal'], radius: 0.8, parts: [
    { shape: 'cylinder', size: [0.1, 3], color: 2, at: [0, 1.5, 0] },
    { shape: 'box', size: [1, 0.6, 0.05], color: 4, at: [0.5, 2.7, 0] },
  ] },
  ground: { tags: ['ground'], parts: [{ shape: 'plane', size: [120, 12], color: 0 }] },
};
