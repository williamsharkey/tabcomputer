// Level: walls on three sides, rows of bricks at the top (the back row is tougher).
export default function setup(g) {
  const { width, top, bottom, rows, cols } = g.tune;
  g.spawn('board', { key: 'board', pos: [0, 0, (top + bottom) / 2] });
  g.spawn('wall', { key: 'wall-left', pos: [-width - 0.25, 0, (top + bottom) / 2] });
  g.spawn('wall', { key: 'wall-right', pos: [width + 0.25, 0, (top + bottom) / 2] });
  g.spawn('roof', { key: 'roof', pos: [0, 0, top - 0.25] });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      g.spawn(r === 0 ? 'hardBrick' : 'brick', { key: `brick-${r}-${c}`, pos: [(c - (cols - 1) / 2) * 2.1, 0, top + 1.5 + r * 1] });
    }
  }
  g.spawn('player', { key: 'player', pos: [0, 0, bottom - 2] });
  g.state.lives = g.tune.lives;
}
