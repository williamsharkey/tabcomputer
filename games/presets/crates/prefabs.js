// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.4, parts: [
    { shape: 'cylinder', size: [0.7, 0.7], color: 3, at: [0, 0.35, 0] },
    { shape: 'sphere', size: [0.45], color: 2, at: [0, 0.9, 0] },
  ] },
  crate: { tags: ['crate'], radius: 0.45, parts: [{ shape: 'box', size: [0.9, 0.9, 0.9], color: 6, at: [0, 0.45, 0] }] },
  spot: { tags: ['goal'], radius: 0.4, parts: [{ shape: 'box', size: [0.8, 0.04, 0.8], color: 1, emissive: 1, at: [0, 0.02, 0] }] },
  // shelves stop crates and the grid walker, but not another game's player (so it can reach the crates)
  shelf: { tags: [], parts: [{ shape: 'box', size: [1, 1, 1], color: 4, at: [0, 0.5, 0] }] },
  floor: { tags: ['ground'], parts: [{ shape: 'plane', size: [11, 9], color: 0 }] },
};
