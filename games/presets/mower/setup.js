// Level: what is in the world at the start. Give things keys so an edit here moves
// them without resetting the rest of the game.
export default function setup(g) {
  g.spawn('ground', { key: 'ground' });
  g.spawn('player', { key: 'player', pos: [0, 0, 6] });
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 10; col++) {
      g.spawn('grass', { key: `grass-${row}-${col}`, pos: [-9 + col * 2, 0, -9 + row * 2] });
    }
  }
  g.spawn('rock', { key: 'rock-1', pos: [-4, 0, -2] });
  g.spawn('rock', { key: 'rock-2', pos: [5, 0, -6] });
  g.state.time = g.tune.time;
}
