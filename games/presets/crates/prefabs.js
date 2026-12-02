// Art: colors are palette indexes (style.json): 0 ground, 1 foliage, 2 light, 3 player, 4 danger, 5 dark, 6 pickup, 7 sky.
export default {
  // a tall blue figure with a white head and a glowing blue ring at its feet, so it is easy to find on the dark floor
  player: { tags: ['player'], radius: 0.4, parts: [
    { shape: 'cylinder', size: [1.1, 0.03], color: 3, emissive: 3, at: [0, 0.02, 0] },
    { shape: 'capsule', size: [0.8, 1.2], color: 3, emissive: 3, at: [0, 0.6, 0] },
    { shape: 'sphere', size: [0.55], color: 2, emissive: 2, at: [0, 1.4, 0] },
  ] },
  // a warm wooden crate with two dark bands, bright against the dark floor
  crate: { tags: ['crate'], radius: 0.45, parts: [
    { shape: 'box', size: [0.92, 0.92, 0.92], color: '#f0a050', at: [0, 0.46, 0] },
    { shape: 'box', size: [0.95, 0.1, 0.95], color: 5, at: [0, 0.22, 0] },
    { shape: 'box', size: [0.95, 0.1, 0.95], color: 5, at: [0, 0.7, 0] },
  ] },
  // a glowing teal pad: a bright emissive disc with a lighter core, so it reads as lit
  spot: { tags: ['goal'], radius: 0.4, parts: [
    { shape: 'cylinder', size: [0.92, 0.04], color: 1, emissive: 1, at: [0, 0.02, 0] },
    { shape: 'cylinder', size: [0.5, 0.06], color: 2, emissive: 1, at: [0, 0.05, 0] },
  ] },
  // shelves stop crates and the grid walker, but not another game's player (so it can reach the crates)
  shelf: { tags: [], parts: [
    { shape: 'box', size: [1, 1, 1], color: '#8a93a8', at: [0, 0.5, 0] },
    { shape: 'box', size: [1.02, 0.06, 1.02], color: 2, at: [0, 1.0, 0] },
  ] },
  floor: { tags: ['ground'], parts: [{ shape: 'plane', size: [16, 12], color: 0 }] },
};
