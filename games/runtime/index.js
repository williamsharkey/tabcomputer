// tabgame: the runtime tabcomputer's Game Studio runs games on (docs/GAMESTUDIO.md).
// A game imports nothing from here unless it wants helpers: systems get `g`.
export { Game, blendsIn } from './game.js';
export { World, Entity, Vec3, vec, seededRandom } from './world.js';
export { Input, parseBindings, replayer } from './input.js';
export { Controls, describeControls } from './controls.js';
export { Audio, freqOf, parseSteps, checkScore } from './audio.js';
export { Signals, templateOf, framesOf } from './signals.js';
export { View, buildObject, colorOf, repaint } from './render.js';
export { loadGame, systemOf, parseManifest, FILES } from './loader.js';
export { bots, botFor, defaultBot } from './bots.js';
export { checkGame } from './check.js';
export { combine, combinedSetup } from './combine.js';
export { cheapVariant, fingerprint, distance, tooClose, nextBatch, MUTATIONS } from './mutate.js';
