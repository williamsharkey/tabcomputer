// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  // Stack's player is the sliding block; in a game with another player, a `slider` slides instead
  player: { tags: ['player', 'slider'], parts: [{ shape: 'box', size: [1, 0.5, 1], color: 3, at: [0, 0.25, 0] }] },
  slider: { tags: ['slider'], parts: [{ shape: 'box', size: [1, 0.5, 1], color: 6, at: [0, 0.25, 0] }] },
  slab: { tags: ['solid'], parts: [{ shape: 'box', size: [1, 0.5, 1], color: 2, at: [0, 0.25, 0] }] },
  chip: { tags: ['chip'], gravity: 20, parts: [{ shape: 'box', size: [1, 0.5, 1], color: 4, at: [0, 0.25, 0] }] },
  ground: { tags: ['ground'], parts: [{ shape: 'plane', size: [40, 40], color: 0, at: [0, -0.01, 0] }] },
};
