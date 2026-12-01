// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 128,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k . h . ks . h . k . h . ks . h h' },
    { inst: 'bass', notes: 'D2 D2 . D2 F2 . D2 . C2 C2 . C2 A1 . C2 .', vol: 0.7 },
    { inst: 'pad', notes: 'D4 . . . . . . . A3 . . . . . . .', vol: 0.3 },
  ],
};
