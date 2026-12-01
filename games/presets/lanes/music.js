// Music: 16 steps per bar; notes like C3, rests are '.', drums are k s h.
export default {
  bpm: 160,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k h s h k h s h k h s h k k s h' },
    { inst: 'bass', notes: 'E2 . E2 E3 . E2 . E3 D2 . D2 D3 . D2 . D3', vol: 0.6 },
    { inst: 'lead', notes: 'B4 . . E5 . . G5 . F#5 . . D5 . . E5 .', vol: 0.3 },
  ],
};
