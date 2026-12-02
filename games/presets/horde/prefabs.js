// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.5, data: { hp: 10 }, parts: [
    { shape: 'capsule', size: [0.8, 1.6], color: 3, at: [0, 0.8, 0] },
    { shape: 'box', size: [0.5, 0.2, 0.3], color: 2, at: [0, 1.25, 0.35] },
  ] },
  zombie: { tags: ['enemy'], radius: 0.45, data: { hp: 2 }, parts: [
    { shape: 'capsule', size: [0.7, 1.5], color: 4, at: [0, 0.75, 0] },
    { shape: 'box', size: [0.9, 0.15, 0.15], color: 5, at: [0, 1.1, 0.4] },
  ] },
  bolt: { tags: ['projectile'], radius: 0.25, parts: [{ shape: 'sphere', size: [0.35], color: 6, emissive: 6, at: [0, 0.9, 0] }] },
  gem: { tags: ['pickup'], radius: 0.4, parts: [{ shape: 'box', size: [0.5, 0.5, 0.5], color: 6, emissive: 6, at: [0, 0.4, 0], rot: [0.6, 0.6, 0] }] },
  ground: { tags: ['ground'], parts: [{ shape: 'plane', size: [50, 50], color: 0 }] },
  boulder: { tags: ['solid'], radius: 0.9, parts: [{ shape: 'box', size: [1.6, 1, 1.6], color: 5, at: [0, 0.5, 0] }] },
};
