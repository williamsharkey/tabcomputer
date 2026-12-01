// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], parts: [{ shape: 'box', size: [5, 0.05, 0.12], color: 2, emissive: 2, at: [0, 0.03, 0] }] },
  pad: { tags: ['pad'], parts: [{ shape: 'cylinder', size: [1.2, 0.15], color: 3, at: [0, 0.08, 0] }] },
  note: { tags: ['note'], parts: [{ shape: 'box', size: [1.2, 0.25, 0.4], color: 6, emissive: 6, at: [0, 0.15, 0] }] },
  lane: { tags: ['ground'], parts: [{ shape: 'plane', size: [1.4, 40], color: 0 }] },
};
