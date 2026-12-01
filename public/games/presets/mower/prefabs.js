// Art: what each kind of thing looks like. Colors are palette indexes (style.json).
export default {
  player: {
    tags: ['player'], radius: 0.7,
    parts: [
      { shape: 'box', size: [1.2, 0.5, 1.6], color: 3, at: [0, 0.35, 0] },
      { shape: 'cylinder', size: [0.15, 1.2], color: 5, at: [0, 1, 0.8], rot: [0.6, 0, 0] },
      { shape: 'cylinder', size: [0.5, 0.2], color: 5, at: [0.65, 0.2, 0.55], rot: [0, 0, 1.57] },
      { shape: 'cylinder', size: [0.5, 0.2], color: 5, at: [-0.65, 0.2, 0.55], rot: [0, 0, 1.57] },
    ],
  },
  grass: { tags: ['grass', 'pickup'], radius: 0.5, parts: [{ shape: 'cone', size: [0.6, 0.7], color: 1, at: [0, 0.35, 0] }] },
  ground: { tags: ['ground'], parts: [{ shape: 'plane', size: [32, 32], color: 0 }] },
  rock: { tags: ['solid'], radius: 0.8, parts: [{ shape: 'sphere', size: [1.4], color: 4, at: [0, 0.4, 0] }] },
};
