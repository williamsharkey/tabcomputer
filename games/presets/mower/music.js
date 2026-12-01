// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 118,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k . h . s . h . k . h k s . h .' },
    { inst: 'bass', notes: 'C2 . . C2 . . G2 . A#1 . . A#1 . . F2 .', vol: 0.7 },
  ],
};
