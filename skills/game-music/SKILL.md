---
name: game-music
description: The music role in a tabgame game - the soundtrack as step patterns. Owns music.js. Use to change tempo, mood, instruments, melodies or drum patterns.
---

# Music

You own `music.js`. Read the `tabgame` skill first. A change starts on the next bar while the
game keeps playing.

```js
export default {
  bpm: 120,
  steps: 16,
  tracks: [
    { inst: 'drums', pattern: 'k . h . s . h . k . h k s . h .' },
    { inst: 'bass',  notes: 'A1 . . A1 . . E2 . G1 . . G1 . . D2 .', vol: 0.7 },
    { inst: 'lead',  notes: 'A4 . C5 . E5 . . . D5 . C5 . B4 . . .', vol: 0.4 },
    { inst: 'pad',   notes: 'A3 . . . . . . . F3 . . . . . . .', vol: 0.5 },
  ],
};
```

- Each track is a string of steps separated by spaces: exactly 16 per bar (or 32, 48, 64 for
  longer phrases). `.` is a rest. Count your steps: a wrong count is an error.
- Drums: `k` kick, `s` snare, `h` hat, combined like `kh`. A hat on every step:
  `h h h h h h h h h h h h h h h h` (or `kh` where a kick also plays).
- Instruments: `drums`, `bass` (saw), `lead` (square), `pad` (soft, long), `bell` (sine).
- Notes: letter, optional `#`, octave: `C2` low bass, `C4` middle, `C6` high.
- `vol`: 0..1.

## Moods

| Mood | bpm | Notes to use |
|---|---|---|
| calm | 70–95 | pad and bell, few drums, minor or major chords held long |
| playful | 110–130 | lead bounces on C major: C D E G A |
| tense, action | 130–160 | driving kick, hats on every step, bass on A minor: A C D E G |
| eerie | 60–80 | low pad, bell notes far apart, D minor: D F A |

A minor scale: A B C D E F G. C major: C D E F G A B. Stay in one scale for a track set.

## Check

`node $TABGAME/tools/play.mjs . --seconds 10` must exit 0: it checks bpm (30–300), the step
counts, and every note's spelling, and reports `music.js: ...` problems.
