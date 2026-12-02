// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.45, data: { lane: 0 }, parts: [
    { shape: 'capsule', size: [0.7, 1.2], color: 3, at: [0, 0.6, 0] },
    { shape: 'box', size: [0.5, 0.15, 0.3], color: 2, at: [0, 1, 0.3] },
  ] },
  barrier: { tags: ['hazard', 'scroll'], radius: 0.7, parts: [
    { shape: 'box', size: [1.8, 0.6, 0.3], color: 4, at: [0, 0.5, 0] },
    { shape: 'box', size: [0.2, 0.5, 0.2], color: 5, at: [-0.7, 0.25, 0] },
    { shape: 'box', size: [0.2, 0.5, 0.2], color: 5, at: [0.7, 0.25, 0] },
  ] },
  token: { tags: ['pickup', 'scroll'], radius: 0.5, parts: [{ shape: 'cylinder', size: [0.6, 0.1], color: 6, emissive: 6, at: [0, 0.8, 0], rot: [0, 0, 1.57] }] },
  post: { tags: ['scroll'], parts: [{ shape: 'box', size: [0.4, 2, 0.4], color: 1, at: [0, 1, 0] }] },
  track: { tags: ['ground'], parts: [{ shape: 'plane', size: [7, 200], color: 0 }, { shape: 'plane', size: [60, 200], color: 5, at: [0, -0.01, 0] }] },
};
