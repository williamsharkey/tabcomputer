// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 92,
  steps: 16,
  tracks: [
    { inst: 'bass', notes: 'D2 . . . A2 . . . G2 . . . A2 . . .', vol: 0.5 },
    { inst: 'bell', notes: 'F5 . A5 . D6 . . . C6 . A5 . G5 . . .', vol: 0.2 },
    { inst: 'drums', pattern: 'k . . . h . . . k . . . h . . h' },
  ],
};
