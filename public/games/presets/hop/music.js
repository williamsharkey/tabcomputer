// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 140,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k . h . s . h . k k h . s . h h' },
    { inst: 'bass', notes: 'C2 . C3 . G2 . C3 . F2 . F3 . G2 . G3 .', vol: 0.7 },
    { inst: 'lead', notes: 'E5 . G5 . C6 . G5 . A5 . F5 . G5 . . .', vol: 0.35 },
  ],
};
