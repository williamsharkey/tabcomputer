// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 100,
  steps: 16,
  tracks: [
    { inst: 'bass', notes: 'F2 . . . C3 . . . D2 . . . A2 . . .', vol: 0.5 },
    { inst: 'bell', notes: 'A4 . C5 . F5 . . . F5 . E5 . D5 . . .', vol: 0.25 },
    { inst: 'drums', pattern: 'k . . h . . h . k . . h . . h .' },
  ],
};
