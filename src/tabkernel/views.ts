/**
 * The open Linux windows (src/desktop/apps/linux.ts), so a host command the
 * guest runs from one (claude) can take that window's screen and keys while
 * it runs. No DOM work here: the window owns its terminal.
 */
import type { Terminal } from '@xterm/xterm';
import type { DesktopWindow } from '../desktop/wm';

export interface LinuxView {
  win: DesktopWindow;
  term: Terminal;
  /** When the person last typed in it */
  lastInput: number;
  /** Route the window's keys to `fn` until the returned function is called */
  takeKeys(fn: (data: string) => void): () => void;
  /** Run a tabcomputer command line in this window's place (a terminal over it) until it ends: its status */
  runTab?(line: string, cwd: string, env: Record<string, string>): Promise<number>;
}

const views = new Set<LinuxView>();

export function registerLinuxView(v: LinuxView): void { views.add(v); }
export function unregisterLinuxView(v: LinuxView): void { views.delete(v); }

/** The window a command typed just now came from: the one typed in last. */
export function lastTypedLinuxView(): LinuxView | null {
  let best: LinuxView | null = null;
  for (const v of views) if (!best || v.lastInput > best.lastInput) best = v;
  return best;
}
