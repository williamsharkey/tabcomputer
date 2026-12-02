// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  // The sheepdog: a bright blue body with dark legs, a white tail and a dark nose, so it reads at a glance.
  player: { tags: ['player'], radius: 0.5, parts: [
    { shape: 'box', size: [0.8, 0.6, 1.1], color: 3, at: [0, 0.6, 0] },              // body
    { shape: 'box', size: [0.66, 0.6, 0.6], color: 3, at: [0, 0.95, 0.8] },          // head
    { shape: 'box', size: [0.36, 0.3, 0.4], color: 2, at: [0, 0.82, 1.15] },         // white muzzle
    { shape: 'sphere', size: [0.14], color: 5, at: [0, 0.9, 1.37] },                 // nose
    { shape: 'sphere', size: [0.1], color: 5, at: [0.18, 1.06, 1.1] },               // eyes
    { shape: 'sphere', size: [0.1], color: 5, at: [-0.18, 1.06, 1.1] },
    { shape: 'cone', size: [0.24, 0.32], color: 5, at: [0.2, 1.36, 0.75] },          // ears
    { shape: 'cone', size: [0.24, 0.32], color: 5, at: [-0.2, 1.36, 0.75] },
    { shape: 'box', size: [0.14, 0.14, 0.6], color: 2, at: [0, 0.95, -0.85], rot: [-0.5, 0, 0] }, // white tail
    { shape: 'box', size: [0.2, 0.42, 0.2], color: 5, at: [0.28, 0.21, 0.36] },      // legs
    { shape: 'box', size: [0.2, 0.42, 0.2], color: 5, at: [-0.28, 0.21, 0.36] },
    { shape: 'box', size: [0.2, 0.42, 0.2], color: 5, at: [0.28, 0.21, -0.36] },
    { shape: 'box', size: [0.2, 0.42, 0.2], color: 5, at: [-0.28, 0.21, -0.36] },
  ] },
  // A sheep: a fluffy white cloud of wool with a big dark face, white eyes and little ears.
  sheep: { tags: ['sheep', 'loose'], radius: 0.5, parts: [
    { shape: 'sphere', size: [0.95], color: 2, at: [0, 0.65, 0] },                   // wool
    { shape: 'sphere', size: [0.6], color: 2, at: [0.32, 0.75, 0.1] },
    { shape: 'sphere', size: [0.62], color: 2, at: [-0.32, 0.78, -0.1] },
    { shape: 'sphere', size: [0.55], color: 2, at: [0.05, 0.86, -0.32] },
    { shape: 'box', size: [0.42, 0.4, 0.42], color: 5, at: [0, 0.8, 0.6] },          // dark face
    { shape: 'box', size: [0.16, 0.08, 0.12], color: 5, at: [0.3, 0.9, 0.58] },      // ears
    { shape: 'box', size: [0.16, 0.08, 0.12], color: 5, at: [-0.3, 0.9, 0.58] },
    { shape: 'sphere', size: [0.1], color: 2, at: [0.12, 0.86, 0.83] },              // eyes
    { shape: 'sphere', size: [0.1], color: 2, at: [-0.12, 0.86, 0.83] },
    { shape: 'box', size: [0.13, 0.35, 0.13], color: 5, at: [0.22, 0.17, 0.22] },    // legs
    { shape: 'box', size: [0.13, 0.35, 0.13], color: 5, at: [-0.22, 0.17, 0.22] },
    { shape: 'box', size: [0.13, 0.35, 0.13], color: 5, at: [0.22, 0.17, -0.22] },
    { shape: 'box', size: [0.13, 0.35, 0.13], color: 5, at: [-0.22, 0.17, -0.22] },
  ] },
  fence: { tags: ['solid'], parts: [{ shape: 'box', size: [1, 0.8, 1], color: 5, at: [0, 0.4, 0] }] },
  // The pen: a bright gold floor with a tall glowing beacon you can see from across the meadow.
  pen: { tags: ['goal'], radius: 3, parts: [
    { shape: 'plane', size: [10, 5], color: 6, at: [0, 0.01, 0] },
    { shape: 'cylinder', size: [0.4, 7], color: 6, emissive: 6, at: [0, 3.5, 0] },    // beacon pole
    { shape: 'cone', size: [1.3, 1.6], color: 6, emissive: 6, at: [0, 7.8, 0] },      // beacon tip
  ] },
  // The meadow: grass with darker foliage patches so the open field has texture.
  meadow: { tags: ['ground'], parts: [
    { shape: 'plane', size: [60, 70], color: 0 },
    { shape: 'plane', size: [4, 3], color: 1, at: [-8, 0.003, 4] },
    { shape: 'plane', size: [5, 3], color: 1, at: [9, 0.003, -4] },
    { shape: 'plane', size: [3, 4], color: 1, at: [-4, 0.003, -8] },
    { shape: 'plane', size: [4, 2.5], color: 1, at: [6, 0.003, 6] },
    { shape: 'plane', size: [3, 3], color: 1, at: [-10, 0.003, -6] },
    { shape: 'plane', size: [4, 2], color: 1, at: [2, 0.003, 2] },
  ] },
};
