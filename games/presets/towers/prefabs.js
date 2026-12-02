// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.5, parts: [
    { shape: 'capsule', size: [0.8, 1.4], color: 3, at: [0, 0.7, 0] },
    { shape: 'cone', size: [0.9, 0.5], color: 6, at: [0, 1.65, 0] },
  ] },
  creep: { tags: ['enemy'], radius: 0.5, data: { hp: 3, wp: 0 }, parts: [{ shape: 'sphere', size: [1.1], color: 4, at: [0, 0.55, 0] }] },
  tower: { tags: ['tower', 'solid'], radius: 0.7, parts: [
    { shape: 'cylinder', size: [1.2, 2], color: 2, at: [0, 1, 0] },
    { shape: 'cone', size: [1.4, 0.8], color: 3, at: [0, 2.4, 0] },
  ] },
  dart: { tags: ['projectile'], radius: 0.3, parts: [{ shape: 'sphere', size: [0.3], color: 6, emissive: 6, at: [0, 1.8, 0] }] },
  waypoint: { tags: ['path'], parts: [{ shape: 'plane', size: [2.4, 2.4], color: 5, at: [0, 0.02, 0] }] },
  site: { tags: ['target'], radius: 0.8, parts: [{ shape: 'ring', size: [1.4], color: 6, at: [0, 0.03, 0], rot: [-1.57, 0, 0] }] },
  base: { tags: ['base', 'solid'], radius: 1.5, parts: [{ shape: 'box', size: [3, 2.5, 3], color: 3, at: [0, 1.25, 0] }] },
  ground: { tags: ['ground'], parts: [{ shape: 'plane', size: [44, 44], color: 0 }] },
};
