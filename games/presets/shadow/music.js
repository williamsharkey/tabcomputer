// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 88,
  steps: 16,
  tracks: [
    { inst: 'bass', notes: 'E2 . . E2 . . . . F2 . . F2 . . . .', vol: 0.6 },
    { inst: 'pad', notes: 'E3 . . . . . . . . . . . . . . .', vol: 0.3 },
    { inst: 'drums', pattern: 'k . . . . . h . . . k . . . h .' },
  ],
};
