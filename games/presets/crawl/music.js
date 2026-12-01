// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 84,
  steps: 16,
  tracks: [
    { inst: 'pad', notes: 'A2 . . . . . . . F2 . . . . . . .', vol: 0.4 },
    { inst: 'bell', notes: 'E5 . . . . . C5 . . . . . B4 . . .', vol: 0.2 },
    { inst: 'drums', pattern: 'k . . . . . . . k . . . s . . .' },
  ],
};
