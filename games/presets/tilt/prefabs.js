// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.4, parts: [
    { shape: 'sphere', size: [0.8], color: 3, emissive: 3, at: [0, 0.4, 0] },
    { shape: 'sphere', size: [0.22], color: 2, emissive: 2, at: [-0.15, 0.6, -0.15] },
  ] },
  ridge: { tags: ['solid'], parts: [
    { shape: 'box', size: [1, 0.8, 1], color: 1, at: [0, 0.4, 0] },
    { shape: 'box', size: [1.04, 0.06, 1.04], color: 2, at: [0, 0.8, 0] },
  ] },
  hole: { tags: ['hazard'], radius: 0.55, parts: [
    { shape: 'cylinder', size: [1.1, 0.02], color: 5, at: [0, 0.01, 0] },
    { shape: 'ring', size: [1.2], color: 4, emissive: 4, at: [0, 0.03, 0], rot: [-1.57, 0, 0] },
  ] },
  crystal: { tags: ['pickup'], radius: 0.35, parts: [
    { shape: 'box', size: [0.45, 0.45, 0.45], color: 6, emissive: 6, at: [0, 0.4, 0], rot: [0.6, 0.6, 0] },
  ] },
  finish: { tags: ['goal'], radius: 0.6, parts: [
    { shape: 'cylinder', size: [1.3, 0.05], color: 2, emissive: 2, at: [0, 0.03, 0] },
    { shape: 'ring', size: [1.5], color: 6, emissive: 6, at: [0, 0.07, 0], rot: [-1.57, 0, 0] },
    { shape: 'cylinder', size: [0.12, 2.4], color: 2, emissive: 2, at: [0, 1.2, 0] },
  ] },
  board: { tags: ['ground'], parts: [{ shape: 'box', size: [21, 0.4, 21], color: 0, at: [0, -0.2, 0] }] },
};
