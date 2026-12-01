// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 124,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k . h . s . h . k . h . s . h .' },
    { inst: 'bass', notes: 'C2 . C2 . D#2 . D#2 . F2 . F2 . G2 . A#1 .', vol: 0.6 },
    { inst: 'bell', notes: 'G5 . . . D#5 . . . F5 . . . D5 . . .', vol: 0.2 },
  ],
};
