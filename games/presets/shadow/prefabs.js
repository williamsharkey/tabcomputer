// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player'], radius: 0.4, parts: [
    { shape: 'capsule', size: [0.6, 1.2], color: 3, at: [0, 0.6, 0] },
    { shape: 'box', size: [0.5, 0.12, 0.2], color: 2, at: [0, 1, 0.25] },
  ] },
  // the see-through cone shows the view: 6 long, 70 degrees wide (match viewRange and viewAngle)
  guard: { tags: ['enemy', 'guard'], radius: 0.45, data: { leg: 0 }, parts: [
    { shape: 'capsule', size: [0.8, 1.5], color: 4, at: [0, 0.75, 0] },
    { shape: 'cone', size: [6.9, 6], color: 2, at: [0, 0.3, 3], rot: [-1.57, 0, 0], opacity: 0.18 },
  ] },
  cover: { tags: ['solid'], parts: [{ shape: 'box', size: [1, 2, 1], color: 5, at: [0, 1, 0] }] },
  jewel: { tags: ['pickup'], radius: 0.4, parts: [{ shape: 'box', size: [0.35, 0.35, 0.35], color: 6, emissive: 6, at: [0, 0.4, 0], rot: [0.6, 0.6, 0] }] },
  hatch: { tags: ['goal'], radius: 0.8, parts: [{ shape: 'ring', size: [1.6], color: 1, emissive: 1, at: [0, 0.05, 0], rot: [-1.57, 0, 0] }] },
  floor: { tags: ['ground'], parts: [{ shape: 'plane', size: [30, 30], color: 0 }] },
};
