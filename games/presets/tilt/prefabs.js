// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.4, parts: [{ shape: 'sphere', size: [0.8], color: 3, at: [0, 0.4, 0] }] },
  ridge: { tags: ['solid'], parts: [{ shape: 'box', size: [1, 0.8, 1], color: 1, at: [0, 0.4, 0] }] },
  hole: { tags: ['hazard'], radius: 0.55, parts: [{ shape: 'cylinder', size: [1.1, 0.02], color: 5, at: [0, 0.01, 0] }] },
  crystal: { tags: ['pickup'], radius: 0.35, parts: [{ shape: 'box', size: [0.3, 0.3, 0.3], color: 6, emissive: 6, at: [0, 0.35, 0], rot: [0.6, 0.6, 0] }] },
  finish: { tags: ['goal'], radius: 0.6, parts: [{ shape: 'ring', size: [1.4], color: 2, emissive: 2, at: [0, 0.02, 0], rot: [-1.57, 0, 0] }] },
  board: { tags: ['ground'], parts: [{ shape: 'box', size: [21, 0.4, 21], color: 0, at: [0, -0.2, 0] }] },
};
