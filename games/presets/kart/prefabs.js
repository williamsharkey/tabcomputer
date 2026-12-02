// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.8, data: { speed: 0 }, parts: [
    { shape: 'box', size: [1.2, 0.4, 2], color: 3, at: [0, 0.4, 0] },
    { shape: 'box', size: [0.7, 0.4, 0.6], color: 2, at: [0, 0.75, -0.2] },
    { shape: 'cylinder', size: [0.05, 1.0], color: 2, at: [0, 1.45, 0.5] },
    { shape: 'box', size: [0.5, 0.3, 0.05], color: 3, emissive: 3, at: [0.27, 1.8, 0.5] },
    { shape: 'cylinder', size: [0.5, 0.3], color: 5, at: [0.7, 0.25, 0.7], rot: [0, 0, 1.57] },
    { shape: 'cylinder', size: [0.5, 0.3], color: 5, at: [-0.7, 0.25, 0.7], rot: [0, 0, 1.57] },
    { shape: 'cylinder', size: [0.5, 0.3], color: 5, at: [0.7, 0.25, -0.7], rot: [0, 0, 1.57] },
    { shape: 'cylinder', size: [0.5, 0.3], color: 5, at: [-0.7, 0.25, -0.7], rot: [0, 0, 1.57] },
  ] },
  gate: { tags: ['goal'], radius: 3.5, parts: [
    { shape: 'cylinder', size: [0.3, 3.2], color: 2, at: [-3, 1.6, 0] },
    { shape: 'cylinder', size: [0.3, 3.2], color: 2, at: [3, 1.6, 0] },
    { shape: 'torus', size: [6, 0.3], color: 6, emissive: 6, at: [0, 3.2, 0] },
    { shape: 'cone', size: [1.4, 1.4], color: 6, emissive: 6, at: [0, 0.7, 4], rot: [1.57, 0, 0] },
  ] },
  tire: { tags: ['solid'], radius: 0.7, parts: [
    { shape: 'torus', size: [1.2, 0.4], color: 4, emissive: 4, at: [0, 0.2, 0], rot: [1.57, 0, 0] },
    { shape: 'cylinder', size: [0.6, 0.12], color: 2, at: [0, 0.27, 0] },
  ] },
  road: { tags: ['ground'], parts: [{ shape: 'plane', size: [70, 50], color: 0 }] },
};
