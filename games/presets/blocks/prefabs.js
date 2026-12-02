// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.35, parts: [
    { shape: 'box', size: [0.8, 0.9, 0.6], color: 3, at: [0, 0.45, 0] },
    { shape: 'box', size: [0.7, 0.7, 0.7], color: 2, at: [0, 1.25, 0] },
    { shape: 'box', size: [0.8, 0.2, 0.8], color: '#ff7a1a', at: [0, 1.7, 0] },
    { shape: 'box', size: [0.5, 0.18, 0.08], color: 5, at: [0, 1.28, 0.36] },
    { shape: 'box', size: [0.2, 0.2, 0.5], color: 5, at: [0.5, 0.6, 0.1] },
  ] },
  stone: { tags: ['block', 'solid'], parts: [{ shape: 'box', size: [1, 1, 1], color: 5, at: [0, 0.5, 0] }] },
  ore: { tags: ['block', 'solid', 'pickup'], radius: 0.5, parts: [
    { shape: 'box', size: [1, 1, 1], color: 6, at: [0, 0.5, 0] },
    { shape: 'box', size: [0.22, 0.22, 0.04], color: 5, at: [-0.25, 0.7, 0.52] },
    { shape: 'box', size: [0.18, 0.18, 0.04], color: 5, at: [0.22, 0.3, 0.52] },
    { shape: 'box', size: [0.2, 0.2, 0.04], color: 5, at: [-0.1, 0.4, -0.52] },
    { shape: 'sphere', size: [0.26], color: '#fff6b0', emissive: '#fff6b0', at: [0.2, 0.7, 0.5] },
    { shape: 'sphere', size: [0.22], color: '#fff6b0', emissive: '#fff6b0', at: [-0.25, 0.25, 0.5] },
  ] },
  turf: { tags: ['ground'], parts: [{ shape: 'plane', size: [21, 21], color: 1 }] },
};
