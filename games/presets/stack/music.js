// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 96,
  steps: 16,
  tracks: [
    { inst: 'pad', notes: 'C3 . . . . . . . A2 . . . . . . .', vol: 0.4 },
    { inst: 'bell', notes: 'E5 . G5 . C6 . . . A5 . G5 . E5 . . .', vol: 0.25 },
    { inst: 'drums', pattern: 'k . . h . . k . . . h . s . . .' },
  ],
};
