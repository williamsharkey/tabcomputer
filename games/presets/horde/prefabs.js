// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.5, data: { hp: 10 }, parts: [
    { shape: 'capsule', size: [1.1, 1.9], color: 3, at: [0, 0.95, 0] },
    { shape: 'sphere', size: [0.75], color: 2, at: [0, 2.05, 0] },
    { shape: 'box', size: [0.7, 0.25, 0.35], color: 5, at: [0, 2.12, 0.33] },
    { shape: 'ring', size: [1.6], color: 3, emissive: 3, at: [0, 0.06, 0], rot: [-1.57, 0, 0] },
  ] },
  zombie: { tags: ['enemy'], radius: 0.45, data: { hp: 2 }, parts: [
    { shape: 'capsule', size: [1.05, 1.8], color: 4, at: [0, 0.9, 0] },
    { shape: 'box', size: [1.4, 0.22, 0.22], color: 5, at: [0, 1.25, 0.5] },
    { shape: 'sphere', size: [0.26], color: 2, emissive: 2, at: [0.2, 1.75, 0.36] },
    { shape: 'sphere', size: [0.26], color: 2, emissive: 2, at: [-0.2, 1.75, 0.36] },
    { shape: 'ring', size: [1.3], color: 4, emissive: 4, at: [0, 0.06, 0], rot: [-1.57, 0, 0] },
  ] },
  bolt: { tags: ['projectile'], radius: 0.25, parts: [{ shape: 'sphere', size: [0.5], color: 2, emissive: 2, at: [0, 0.9, 0] }] },
  gem: { tags: ['pickup'], radius: 0.4, parts: [
    { shape: 'box', size: [0.95, 0.95, 0.95], color: 6, emissive: 6, at: [0, 0.7, 0], rot: [0.6, 0.6, 0] },
    { shape: 'ring', size: [1.6], color: 6, emissive: 6, at: [0, 0.06, 0], rot: [-1.57, 0, 0] },
  ] },
  ground: { tags: ['ground'], parts: [{ shape: 'plane', size: [50, 50], color: 0 }] },
  boulder: { tags: ['solid'], radius: 0.9, parts: [
    { shape: 'box', size: [1.7, 1.2, 1.7], color: '#b9b2a4', at: [0, 0.6, 0] },
    { shape: 'box', size: [1.1, 0.5, 1.1], color: '#d6cfc0', at: [0.1, 1.45, -0.1], rot: [0, 0.4, 0] },
  ] },
};
