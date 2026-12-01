// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.5, parts: [
    { shape: 'cylinder', size: [1, 0.5], color: 3, at: [0, 0.4, 0] },
    { shape: 'box', size: [0.25, 0.25, 0.9], color: 2, at: [0, 0.75, 0.45] },
  ] },
  drone: { tags: ['enemy'], radius: 0.5, data: { hp: 2 }, parts: [
    { shape: 'sphere', size: [0.9], color: 4, emissive: 4, at: [0, 0.6, 0] },
    { shape: 'torus', size: [1.3, 0.1], color: 5, at: [0, 0.6, 0], rot: [1.57, 0, 0] },
  ] },
  bullet: { tags: ['projectile'], radius: 0.2, parts: [{ shape: 'sphere', size: [0.3], color: 6, emissive: 6, at: [0, 0.6, 0] }] },
  floor: { tags: ['ground'], parts: [{ shape: 'plane', size: [34, 34], color: 0 }] },
  pillar: { tags: ['solid'], radius: 1, parts: [{ shape: 'box', size: [1.8, 2, 1.8], color: 1, at: [0, 1, 0] }] },
};
