// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 100,
  steps: 16,
  tracks: [
    { inst: 'bell', notes: 'C5 . E5 . G5 . E5 . D5 . F5 . A5 . F5 .', vol: 0.2 },
    { inst: 'bass', notes: 'C2 . . . G1 . . . D2 . . . A1 . . .', vol: 0.5 },
    { inst: 'drums', pattern: 'k . h . . . h . k . h . . . h .' },
  ],
};
