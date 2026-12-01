// Node module hooks for headless tabgame (node.mjs registers them): a game's
// `import ... from 'three'` and `from 'tabgame'` resolve to tabcomputer's copies,
// whatever folder the game is in (an eval's temp folder, ~/games/x).
let map = {};
export async function initialize(data) { map = data ?? {}; }
export async function resolve(spec, ctx, next) {
  if (map[spec]) return { url: map[spec], shortCircuit: true };
  return next(spec, ctx);
}
