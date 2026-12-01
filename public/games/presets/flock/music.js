// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 116,
  steps: 16,
  tracks: [
    { inst: 'bass', notes: 'G2 . D2 . G2 . D2 . C2 . G1 . D2 . A1 .', vol: 0.5 },
    { inst: 'lead', notes: 'D5 . B4 . G4 . B4 . C5 . E5 . D5 . . .', vol: 0.25 },
    { inst: 'drums', pattern: 'k . h k s . h . k . h k s . h h' },
  ],
};
