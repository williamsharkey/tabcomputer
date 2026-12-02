// Level: the arena. Keys let an edit here move things without resetting play.
export default function setup(g) {
  g.spawn('ground', { key: 'ground' });
  g.spawn('player', { key: 'player', pos: [0, 0, 0] });
  const stones = [[-8, -6], [7, -9], [10, 6], [-11, 8], [3, 12]];
  stones.forEach(([x, z], i) => g.spawn('boulder', { key: `stone-${i}`, pos: [x, 0, z] }));
}
