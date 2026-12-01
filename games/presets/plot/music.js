// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 104,
  steps: 16,
  tracks: [
    { inst: 'bass', notes: 'G2 . . D2 . . G2 . C2 . . G2 . . D2 .', vol: 0.5 },
    { inst: 'lead', notes: 'B4 . D5 . G5 . . . E5 . D5 . B4 . A4 .', vol: 0.25 },
    { inst: 'drums', pattern: 'k . h . . . h . k . h . s . h .' },
  ],
};
