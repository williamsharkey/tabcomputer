/**
 * Game Feed's builder (docs/GAMEFEED.md): Claude Code in the tab, one-shot (`claude -p`, Haiku),
 * rebuilding each new game cell from its template toward its text while the cell shows it live
 * (the folder's edits go straight into the running game). Jobs run one or two at a time; a cell
 * that leaves the screen before its turn is dropped from the queue. A sign-in Claude asks for
 * stops the queue until the app has had the person sign in.
 */
export type JobKind = 'build' | 'mod' | 'propose';
export interface Job { cell: string; dir: string; kind: JobKind; text: string; template?: string; taste: string; avoid?: string[] }
export interface RunResult { stdout: string; stderr: string; exitCode: number }
/** Runs a command line in `cwd` (the app gives each worker its own shell and hidden terminal) */
export type Runner = (worker: number, cwd: string, line: string) => Promise<RunResult>;

const shq = (s: string) => `'${String(s).replace(/'/g, `'\\''`)}'`;
/** Claude's answer when nobody has signed in on this tab yet */
export const NEEDS_SIGNIN = /not logged in|please run \/login|\/login|invalid api key|authenticat|oauth|credential|401/i;
/** Claude Code not in the tab yet (its download still going on a first visit) */
export const NOT_YET = /isn't installed|not installed|command not found|couldn't send it|still installing/i;

export function jobMessage(j: Job): string {
  const who = `What this person likes, from their taps:\n${j.taste}`;
  if (j.kind === 'propose') {
    return `Propose 6 new ideas for small games or toys (a music toy or a drawing toy counts) for a feed this person taps through on a phone. ${who}\nNot these, already shown: ${(j.avoid ?? []).slice(-20).join(' | ')}.\nEach idea is one concrete picture under 80 characters, like "a lighthouse beam guiding boats past rocks at night". Mix some close to what they liked with a couple of surprises. Use no tools. Answer with only a JSON array of 6 strings.`;
  }
  const rules = 'It plays on a small square tile in a feed and full screen on phones: the player and what matters must be big and easy to see, controls one stick and at most two buttons. Work fast: at most two `game test .` runs, then stop. Reply in one plain sentence saying what it is now.';
  if (j.kind === 'mod') return `Change this game: "${j.text}". Keep the rest as it is. ${rules}\n${who}`;
  return `This folder is a starting point${j.template ? ` (${j.template})` : ''}: rebuild it into "${j.text}". Keep whatever fits, replace what doesn't, and set game.json's title and goal for the new game. ${rules}\n${who}`;
}

export function jobCommand(j: Job, { model, system, disallowed, maxTurns = 40 }: { model: string; system: string; disallowed: string[]; maxTurns?: number }): string {
  const turns = j.kind === 'propose' ? 2 : maxTurns;
  return `cd ${shq(j.dir)} && claude -p ${shq(jobMessage(j))} --model ${model} --output-format json --max-turns ${turns} --append-system-prompt ${shq(system)} --disallowedTools ${disallowed.join(' ')}`;
}

/** Claude's JSON answer (the last line that parses), or the raw text */
export function parseResult(r: RunResult): { ok: boolean; text: string; cost: number; signin: boolean; notYet?: boolean } {
  const lines = `${r.stdout}`.trim().split('\n').reverse();
  for (const l of lines) {
    try {
      const j = JSON.parse(l);
      const text = String(j.result ?? '');
      return { ok: !j.is_error, text, cost: j.total_cost_usd ?? 0, signin: !!j.is_error && NEEDS_SIGNIN.test(text) };
    } catch { /* not JSON */ }
  }
  const text = `${r.stdout}\n${r.stderr}`.trim();
  return { ok: false, text: text.slice(-400), cost: 0, signin: !NOT_YET.test(text) && NEEDS_SIGNIN.test(text), notYet: NOT_YET.test(text) };
}

/** The ideas in a propose job's answer */
export function parseIdeas(text: string): string[] {
  const m = /\[[\s\S]*\]/.exec(text);
  if (!m) return [];
  try { return (JSON.parse(m[0]) as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 3).map((x) => x.trim().slice(0, 120)).slice(0, 8); } catch { return []; }
}

export class Builder {
  queue: Job[] = [];
  running = new Map<number, Job>();
  /** stopped until the person signs in */
  waiting = false;
  /** Claude Code is still being installed in the tab: jobs wait and retry */
  installing = false;
  tries = 0;
  retryMs = 15_000;
  spent = 0;
  /** the last job's outcome (tests, the console) */
  last: { kind: JobKind; ok: boolean; text: string } | null = null;
  constructor(
    private run: Runner,
    private opts: { workers: number; command: (j: Job) => string; onStart?: (j: Job) => void; onDone?: (j: Job, r: ReturnType<typeof parseResult>) => void; onSignin?: () => void },
  ) {}
  add(j: Job, front = false) { this.cancel(j.cell); if (front) this.queue.unshift(j); else this.queue.push(j); this.pump(); }
  /** Drop a cell's queued job (a running one finishes; its result is ignored by the app if the cell is gone) */
  cancel(cell: string) { this.queue = this.queue.filter((j) => j.cell !== cell); }
  keepOnly(cells: Set<string>) { this.queue = this.queue.filter((j) => j.kind === 'propose' || cells.has(j.cell)); }
  busy(cell: string) { return [...this.running.values()].some((j) => j.cell === cell); }
  resume() { this.waiting = false; this.pump(); }
  pump() {
    if (this.waiting || this.installing) return;
    for (let w = 0; w < this.opts.workers; w++) {
      if (this.running.has(w) || !this.queue.length) continue;
      const j = this.queue.shift()!;
      this.running.set(w, j);
      this.opts.onStart?.(j);
      void this.run(w, j.dir, this.opts.command(j)).then(parseResult, (e) => ({ ok: false, text: String(e?.message ?? e), cost: 0, signin: false, notYet: false })).then((r) => {
        this.running.delete(w);
        this.spent += r.cost;
        this.last = { kind: j.kind, ok: r.ok, text: r.text.slice(0, 600) };
        if (r.signin) { this.waiting = true; this.queue.unshift(j); this.opts.onSignin?.(); return; }
        // not installed yet: try again in a while (a first visit downloads it), for about five minutes
        if (r.notYet && this.tries++ < 20) { this.installing = true; this.queue.unshift(j); setTimeout(() => { this.installing = false; this.pump(); }, this.retryMs); this.opts.onSignin?.(); return; }
        this.opts.onDone?.(j, r);
        this.pump();
      });
    }
  }
}
