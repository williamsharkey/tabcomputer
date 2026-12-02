// `game undo`: put the game back as it was before the last agent turn (tabcomputer's `game undo`
// and games/tools/bin/game use this). Each agent turn is a commit ("an agent turn", made by the
// studio's Stop hook); undo reverts the newest one not already undone, so undo twice goes back two.

/** The git log format pickUndo reads */
export const UNDO_LOG = 'git log -n 200 --format=%H%x1f%s%x1f%b%x1e';

/** `git log` (UNDO_LOG) text → the commit to revert, or null when there is nothing to undo */
export function pickUndo(log) {
  const commits = String(log).split('\x1e').map((c) => c.trim()).filter(Boolean).map((c) => {
    const [hash, subject, body = ''] = c.split('\x1f');
    return { hash, subject, body };
  });
  const undone = new Set();
  for (const c of commits) for (const m of c.body.matchAll(/This reverts commit ([0-9a-f]{7,40})/g)) undone.add(m[1]);
  return commits.find((c) => c.subject === 'an agent turn' && ![...undone].some((h) => c.hash.startsWith(h)))?.hash ?? null;
}
