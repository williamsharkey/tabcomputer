// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 112,
  steps: 16,
  tracks: [
    { inst: 'pad', notes: 'D3 . . . . . . . G2 . . . . . . .', vol: 0.4 },
    { inst: 'lead', notes: 'F#5 . A5 . D6 . . . B5 . A5 . F#5 . E5 .', vol: 0.25 },
    { inst: 'drums', pattern: 'k . h . . . h . k . h . s . h .' },
  ],
};
