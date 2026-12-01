// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.4, parts: [
    { shape: 'capsule', size: [0.7, 1.3], color: 3, at: [0, 0.65, 0] },
    { shape: 'cylinder', size: [1, 0.1], color: 6, at: [0, 1.45, 0] },
    { shape: 'cone', size: [0.6, 0.35], color: 6, at: [0, 1.6, 0] },
  ] },
  soil: { tags: ['soil', 'target'], radius: 0.5, parts: [{ shape: 'box', size: [1.6, 0.1, 1.6], color: 5, at: [0, 0.05, 0] }] },
  crop: { tags: ['crop'], radius: 0.5, data: { grow: 0 }, parts: [
    { shape: 'cylinder', size: [0.12, 1], color: 1, at: [0, 0.5, 0] },
    { shape: 'sphere', size: [0.6], color: 6, at: [0, 1.05, 0] },
  ] },
  stall: { tags: ['shop', 'solid'], radius: 1, parts: [
    { shape: 'box', size: [2, 1, 1.2], color: 2, at: [0, 0.5, 0] },
    { shape: 'box', size: [2.4, 0.1, 1.6], color: 4, at: [0, 2, 0] },
    { shape: 'cylinder', size: [0.1, 1], color: 2, at: [-1, 1.5, 0.6] },
    { shape: 'cylinder', size: [0.1, 1], color: 2, at: [1, 1.5, 0.6] },
  ] },
  field: { tags: ['ground'], parts: [{ shape: 'plane', size: [30, 30], color: 0 }] },
};
