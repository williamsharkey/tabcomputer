// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.5, parts: [
    { shape: 'box', size: [0.6, 0.6, 1.2], color: 3, at: [0, 0.5, 0] },
    { shape: 'box', size: [0.5, 0.5, 0.5], color: 3, at: [0, 0.9, 0.6] },
    { shape: 'box', size: [0.4, 0.2, 0.3], color: 2, at: [0, 0.8, 0.95] },
  ] },
  sheep: { tags: ['sheep', 'loose'], radius: 0.5, parts: [
    { shape: 'sphere', size: [1], color: 2, at: [0, 0.6, 0] },
    { shape: 'box', size: [0.35, 0.35, 0.4], color: 5, at: [0, 0.75, 0.5] },
  ] },
  fence: { tags: ['solid'], parts: [{ shape: 'box', size: [1, 0.8, 1], color: 5, at: [0, 0.4, 0] }] },
  pen: { tags: ['goal'], radius: 3, parts: [{ shape: 'plane', size: [10, 5], color: 6, at: [0, 0.01, 0] }] },
  meadow: { tags: ['ground'], parts: [{ shape: 'plane', size: [34, 40], color: 0 }] },
};
