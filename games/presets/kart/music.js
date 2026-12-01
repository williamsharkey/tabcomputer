// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 150,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k h h h s h h k k h h h s h k h' },
    { inst: 'bass', notes: 'A1 A1 A2 A1 G1 G1 G2 G1 F1 F1 F2 F1 G1 G1 G2 G1', vol: 0.6 },
    { inst: 'lead', notes: 'A4 . C5 . E5 . D5 . C5 . . . B4 . G4 .', vol: 0.3 },
  ],
};
