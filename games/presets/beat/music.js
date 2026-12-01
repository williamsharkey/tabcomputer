// Music: 16 steps per bar (4 per beat). Keep bpm equal to game.json tunables.bpm so the notes land on the beat.
export default {
  bpm: 120,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k . h . s . h . k . h . s . h h' },
    { inst: 'bass', notes: 'A1 . A2 . C2 . C3 . D2 . D3 . E2 . E3 .', vol: 0.7 },
    { inst: 'lead', notes: 'A4 . . . E5 . . . D5 . . . C5 . B4 .', vol: 0.3 },
  ],
};
