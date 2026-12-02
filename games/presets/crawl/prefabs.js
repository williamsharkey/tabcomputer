// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.4, parts: [] },
  wall: { tags: ['solid'], radius: 1, parts: [{ shape: 'box', size: [2, 3, 2], color: 5, at: [0, 1.5, 0] }] },
  door: { tags: ['solid', 'door'], radius: 1, parts: [{ shape: 'box', size: [2, 3, 0.4], color: 4, at: [0, 1.5, 0] }] },
  key: { tags: ['pickup', 'key'], radius: 0.5, parts: [{ shape: 'cylinder', size: [0.25, 3], color: 6, emissive: 6, at: [0, 1.5, 0], opacity: 0.35 }, { shape: 'torus', size: [0.4, 0.08], color: 6, emissive: 6, at: [0, 1, 0] }, { shape: 'box', size: [0.08, 0.5, 0.08], color: 6, at: [0, 0.6, 0] }] },
  gold: { tags: ['pickup'], radius: 0.5, parts: [{ shape: 'cylinder', size: [0.4, 0.06], color: 6, emissive: 6, at: [0, 0.8, 0], rot: [1.57, 0, 0] }] },
  exit: { tags: ['goal'], radius: 0.7, parts: [{ shape: 'ring', size: [1.6], color: 2, emissive: 2, at: [0, 0.05, 0] }, { shape: 'cylinder', size: [1.2, 3], color: 1, emissive: 1, at: [0, 1.5, 0], opacity: 0.3 }] },
  floor: { tags: ['ground'], parts: [{ shape: 'plane', size: [24, 24], color: 0 }] },
};
