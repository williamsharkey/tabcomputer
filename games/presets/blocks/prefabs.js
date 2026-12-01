// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.35, parts: [
    { shape: 'box', size: [0.6, 1.2, 0.4], color: 3, at: [0, 0.6, 0] },
    { shape: 'box', size: [0.5, 0.5, 0.5], color: 2, at: [0, 1.45, 0] },
    { shape: 'box', size: [0.15, 0.15, 0.4], color: 5, at: [0.3, 0.8, 0.3] },
  ] },
  stone: { tags: ['block', 'solid'], parts: [{ shape: 'box', size: [1, 1, 1], color: 5, at: [0, 0.5, 0] }] },
  ore: { tags: ['block', 'solid', 'pickup'], radius: 0.5, parts: [
    { shape: 'box', size: [1, 1, 1], color: 5, at: [0, 0.5, 0] },
    { shape: 'box', size: [0.4, 0.4, 1.02], color: 6, emissive: 6, at: [0.1, 0.6, 0] },
    { shape: 'box', size: [1.02, 0.3, 0.3], color: 6, emissive: 6, at: [0, 0.3, 0.2] },
  ] },
  grass: { tags: ['ground'], parts: [{ shape: 'plane', size: [21, 21], color: 1 }] },
};
