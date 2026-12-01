// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 136,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k . . k s . . . k . k . s . . h' },
    { inst: 'bass', notes: 'D2 . . D2 . . F2 . G2 . . G2 . . A2 .', vol: 0.7 },
    { inst: 'lead', notes: 'D5 . F5 . A5 . . . G5 . F5 . E5 . . .', vol: 0.3 },
  ],
};
