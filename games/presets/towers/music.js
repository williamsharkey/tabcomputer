// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 110,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k . h . s . h . k . h . s . h k' },
    { inst: 'bass', notes: 'G1 . . G1 . . D2 . E2 . . E2 . . C2 .', vol: 0.7 },
    { inst: 'bell', notes: 'B4 . D5 . G5 . . . C5 . E5 . G5 . . .', vol: 0.25 },
  ],
};
