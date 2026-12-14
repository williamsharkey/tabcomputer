import type { FileSystem } from './filesystem';
import type { Kernel } from './kernel';

type Activity = 'active' | 'background' | 'paused';
const listeners = new Set<(active: boolean) => void>();
const trimmers = new Map<string, () => number>();
let requested: Activity = 'active';
let hidden = false;
let trimmed = false;

export const workspaceActive = () => requested === 'active' && !hidden;
export const keepIdleWorkers = () => requested !== 'paused' && !trimmed;

export function onWorkspaceActivity(fn: (active: boolean) => void) {
  listeners.add(fn);
  fn(workspaceActive());
  return () => listeners.delete(fn);
}

// Pools register only once loaded. Trimming an unused runtime must never load it.
export function registerIdlePool(name: string, drop: () => number) {
  trimmers.set(name, drop);
}

export function workspaceActivity(fs: FileSystem, kernel: Kernel) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const trimIdle = () => {
    trimmed = !workspaceActive();
    const workers = [...trimmers.values()].reduce((n, drop) => n + drop(), 0);
    // Use the filesystem's normal checks for pinned, dirty and memory-only files.
    const bytes = fs.sweepContent();
    return { workers, bytes };
  };
  const changed = (wasActive: boolean) => {
    const active = workspaceActive();
    if (active === wasActive) return;
    clearTimeout(timer);
    if (active) trimmed = false;
    else timer = setTimeout(trimIdle, 30_000);
    for (const fn of listeners) fn(active);
  };
  const visibility = () => {
    const wasActive = workspaceActive();
    hidden = document.visibilityState === 'hidden';
    changed(wasActive);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', visibility);
    visibility();
  }
  const setActivity = async (mode: Activity) => {
    if (mode !== 'active' && mode !== 'background' && mode !== 'paused') throw new TypeError('Unknown workspace activity');
    const wasActive = workspaceActive();
    requested = mode;
    changed(wasActive);
    const paused = mode === 'paused';
    if (paused) clearTimeout(timer);
    const released = paused ? trimIdle() : { workers: 0, bytes: 0 };
    if (paused) await fs.flushAll();
    // A browser worker cannot be safely frozen in a syscall. Report jobs
    // still running instead of signalling them or replaying them on resume.
    const running = [...kernel.procs.values()].filter(p => p.pid > 1 && !p.exiting && p.state !== 'zombie' && p.state !== 'stopped').map(p => p.pid);
    return { mode: requested, active: workspaceActive(), released, pendingWrites: fs.pendingWrites,
      stopped: [], unsupported: paused ? running : [] };
  };
  return { trimIdle, setActivity };
}
