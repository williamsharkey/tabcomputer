// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  player: { tags: ['player', 'fighter'], radius: 0.7, parts: [
    { shape: 'sphere', size: [1.4], color: 3, at: [0, 0.7, 0] },
    { shape: 'box', size: [0.6, 0.2, 0.3], color: 2, at: [0, 1, 0.6] },
  ] },
  rival: { tags: ['enemy', 'fighter'], radius: 0.7, parts: [
    { shape: 'sphere', size: [1.4], color: 4, at: [0, 0.7, 0] },
    { shape: 'box', size: [0.6, 0.2, 0.3], color: 5, at: [0, 1, 0.6] },
  ] },
  platform: { tags: ['ground'], parts: [
    { shape: 'cylinder', size: [20, 1], color: 0, at: [0, -0.5, 0] },
    { shape: 'ring', size: [19.6], color: 6, at: [0, 0.01, 0], rot: [-1.57, 0, 0] },
  ] },
  water: { tags: ['hazard'], parts: [{ shape: 'plane', size: [120, 120], color: 1, at: [0, -6, 0] }] },
};
