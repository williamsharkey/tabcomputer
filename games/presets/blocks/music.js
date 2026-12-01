// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 90,
  steps: 16,
  tracks: [
    { inst: 'pad', notes: 'C3 . . . . . . . G2 . . . . . . .', vol: 0.35 },
    { inst: 'bell', notes: 'E5 . . G5 . . C6 . . . B5 . . G5 . .', vol: 0.2 },
    { inst: 'bass', notes: 'C2 . . . C2 . . . G1 . . . G1 . . .', vol: 0.5 },
  ],
};
