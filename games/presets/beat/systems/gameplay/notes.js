// On every beat a note (from the pattern) starts down its lane, timed to reach the line leadBeats later.
const PATTERN = '0 1 2 1 0 2 . 1 2 . 0 1 . 2 1 0';

export default function notes(g) {
  if (!g.player || g.over) return;
  const t = g.tune, spb = 60 / t.bpm;
  const beat = Math.floor(g.t / spb);
  if (beat === g.state.beat) return;
  g.state.beat = beat;
  const steps = PATTERN.split(' ');
  const lane = steps[beat % steps.length];
  if (lane === '.') return;
  const late = g.t - beat * spb;
  const travel = t.leadBeats * spb - late;
  g.spawn('note', { pos: [(Number(lane) - 1) * t.laneWidth, 0, -travel * t.noteSpeed], vel: [0, 0, t.noteSpeed], data: { lane: Number(lane) } });
  g.emit('note');
}
