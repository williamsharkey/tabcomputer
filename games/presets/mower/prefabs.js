// Art: what each kind of thing looks like. Colors are palette indexes (style.json).
export default {
  player: {
    tags: ['player'], radius: 0.7,
    parts: [
      { shape: 'box', size: [1.4, 0.6, 1.9], color: 3, at: [0, 0.4, 0] },
      { shape: 'box', size: [0.8, 0.3, 0.8], color: 2, at: [0, 0.85, -0.25] },
      { shape: 'cylinder', size: [0.15, 1.2], color: 5, at: [0, 1, 0.9], rot: [0.6, 0, 0] },
      { shape: 'cylinder', size: [0.55, 0.22], color: 5, at: [0.7, 0.28, 0.6], rot: [0, 0, 1.57] },
      { shape: 'cylinder', size: [0.55, 0.22], color: 5, at: [-0.7, 0.28, 0.6], rot: [0, 0, 1.57] },
    ],
  },
  grass: { tags: ['grass', 'pickup'], radius: 0.5, parts: [
    { shape: 'cone', size: [0.36, 1.0], color: 1, at: [0, 0.5, 0] },
    { shape: 'cone', size: [0.3, 0.75], color: 1, at: [0.2, 0.38, 0.12] },
    { shape: 'cone', size: [0.3, 0.7], color: 1, at: [-0.18, 0.35, -0.1] },
  ] },
  ground: { tags: ['ground'], parts: [{ shape: 'plane', size: [80, 80], color: 0 }] },
  rock: { tags: ['solid'], radius: 0.8, parts: [{ shape: 'sphere', size: [1.4], color: 5, at: [0, 0.4, 0] }] },
};
