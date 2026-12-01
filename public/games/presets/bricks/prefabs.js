// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 1.5, parts: [{ shape: 'box', size: [3, 0.5, 0.6], color: 3, at: [0, 0.25, 0] }] },
  ball: { tags: ['ball'], radius: 0.3, parts: [{ shape: 'sphere', size: [0.6], color: 2, emissive: 2, at: [0, 0.3, 0] }] },
  brick: { tags: ['brick', 'solid'], radius: 0.9, parts: [{ shape: 'box', size: [1.8, 0.6, 0.8], color: 6, at: [0, 0.3, 0] }] },
  hardBrick: { tags: ['brick', 'solid'], radius: 0.9, data: { hp: 2 }, parts: [{ shape: 'box', size: [1.8, 0.6, 0.8], color: 4, at: [0, 0.3, 0] }] },
  wall: { tags: ['solid'], parts: [{ shape: 'box', size: [0.5, 0.8, 20], color: 1, at: [0, 0.4, 0] }] },
  roof: { tags: ['solid'], parts: [{ shape: 'box', size: [17, 0.8, 0.5], color: 1, at: [0, 0.4, 0] }] },
  board: { tags: ['ground'], parts: [{ shape: 'plane', size: [17, 20], color: 0 }] },
};
