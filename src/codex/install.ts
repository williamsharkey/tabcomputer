import type { FileSystem } from '../filesystem';
import { INTEGRITY, PATHS, SIZES, VERSION, type Files } from './release';

export const ROOT = '/var/cache/tabcomputer/codex/' + VERSION + '-linux-x64';
const ready = ROOT + '/.ready';
type Say = (message: string) => void;
type Stages = Record<keyof Files, ReturnType<FileSystem['reserveBlob']>['stage']>;
type Download = (signal: AbortSignal, say: Say, stages: Stages) => Promise<Files>;

function download(signal: AbortSignal, say: Say, stages: Stages): Promise<Files> {
  const worker = new Worker(new URL('./install-worker.ts', import.meta.url), { type: 'module' });
  let cancel: () => void;
  const result = new Promise<Files>((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = e => reject(new Error(e.message || 'The download worker stopped.'));
    worker.onmessageerror = () => reject(new Error('Could not unpack Codex.'));
    worker.onmessage = ({ data }) => {
      if (data.status) say(data.status);
      else if (data.files) resolve(data.files);
      else reject(new Error(data.error));
    };
    worker.postMessage(stages);
  });
  return result.finally(() => {
    signal.removeEventListener('abort', cancel);
    worker.terminate();
  });
}

async function cached(fs: FileSystem): Promise<boolean> {
  try {
    if (await fs.readFile(ready, 'utf8') !== INTEGRITY) return false;
    for (const path of PATHS) {
      const stat = await fs.stat(ROOT + '/' + path);
      if (stat.type !== 'file' || stat.size !== SIZES[path] || !(stat.mode & 0o111)) return false;
    }
    return true;
  } catch { return false; }
}

// Chromium can report gigabytes free while refusing even small transactions.
// Stop a stuck save so the installer can release its queued blocks.
async function save(fs: FileSystem, signal: AbortSignal) {
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    await Promise.race([fs.sync(), new Promise<never>((_, reject) => {
      const check = () => {
        if (signal.aborted) reject(signal.reason);
        else if (fs.storageStalled || fs.storageFull) reject(new Error('Browser storage refused the Codex cache. Free space or use a regular browser profile.'));
      };
      timer = setInterval(check, 250);
      check();
    })]);
  } finally {
    clearInterval(timer);
  }
}

async function install(fs: FileSystem, signal: AbortSignal, say: Say, get: Download, offline: boolean) {
  if (await cached(fs)) return;
  if (offline) throw new Error('This offline guest has no cached Codex release.');
  signal.throwIfAborted();
  say(`Downloading Codex ${VERSION} from npm (157 MB)…`);
  const written: string[] = [];
  const reservations = PATHS.map(() => fs.reserveBlob());
  try {
    await save(fs, signal);
    signal.throwIfAborted();
    const stages = Object.fromEntries(PATHS.map((path, i) => [path, reservations[i].stage])) as Stages;
    const files = await get(signal, say, stages);
    signal.throwIfAborted();
    await fs.mkdir(ROOT, { recursive: true });
    await fs.unlink(ready).catch(() => {});
    for (const path of PATHS) {
      signal.throwIfAborted();
      const dest = ROOT + '/' + path;
      await fs.mkdir(dest.slice(0, dest.lastIndexOf('/')), { recursive: true });
      // The worker committed the blocks and transferred the same bytes for
      // the first launch. Publishing the file only queues its metadata.
      await fs.writeFile(dest, files[path], { mode: 0o755, stagedBlob: stages[path].id });
      written.push(dest);
    }
    await save(fs, signal);
    signal.throwIfAborted();
    await fs.writeFile(ready, INTEGRITY);
    await save(fs, signal);
  } catch (error) {
    for (const file of [ready, ...written]) await fs.unlink(file).catch(() => {});
    throw error;
  } finally {
    for (const reservation of reservations) reservation.release();
  }
}

// One download per filesystem. Cancelling one of two launches leaves the other running.
interface Job { controller: AbortController; done: Promise<void>; listeners: Set<Say> }
const jobs = new WeakMap<FileSystem, Job>();
export async function ensureCodex(fs: FileSystem, say: Say, signal?: AbortSignal, offline = false, get = download) {
  signal?.throwIfAborted();
  let job = jobs.get(fs);
  if (!job) {
    const controller = new AbortController();
    const listeners = new Set<Say>();
    const done = install(fs, controller.signal, s => listeners.forEach(fn => fn(s)), get, offline)
      .finally(() => jobs.delete(fs));
    job = { controller, listeners, done };
    jobs.set(fs, job);
  } else say('Waiting for Codex…');
  const current = job;
  // Each waiter owns its listener even if callers share the same callback.
  const listener = (s: string) => say(s);
  current.listeners.add(listener);
  try {
    await new Promise<void>((resolve, reject) => {
      const cancel = () => reject(signal?.reason);
      signal?.addEventListener('abort', cancel, { once: true });
      current.done.then(resolve, reject).finally(() => signal?.removeEventListener('abort', cancel));
    });
  } finally {
    current.listeners.delete(listener);
    if (!current.listeners.size) current.controller.abort();
  }
}
