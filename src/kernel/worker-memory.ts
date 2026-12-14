import type { Kernel } from './kernel';
import type { Process } from './process';
import type { GuestWorker } from './worker-host';

export interface MemoryBreakdown {
  bytes: number;
  breakdown: { bytes: number; attribution: { scope: string; url?: string }[] }[];
}

type Sample = { url: string; bytes: number; at: number };
const samples = new WeakMap<Process, Sample>();
const workerUrl = (p: Process) => (p.data.worker as GuestWorker | undefined)?.memoryUrl;

/** Approximate resident bytes attributed to the primary worker, never the
 * page's heap. Expire stale samples and invalidate immediately on exec. */
export function workerBytes(p: Process): number | undefined {
  const sample = samples.get(p);
  if (!sample || workerUrl(p) !== sample.url || Date.now() - sample.at > 120_000) return undefined;
  return sample.bytes;
}

export async function sampleWorkers(kernel: Kernel, measure?: () => Promise<MemoryBreakdown>) {
  if (!measure) {
    const perf = globalThis.performance as Performance & { measureUserAgentSpecificMemory?: () => Promise<MemoryBreakdown> };
    if (!perf?.measureUserAgentSpecificMemory) return null;
    measure = () => perf.measureUserAgentSpecificMemory!();
  }
  // Measurement can wait for GC. A process that exited or changed workers
  // during the wait cannot safely be charged to either lease.
  const owners = new Map<string, Process>();
  for (const proc of kernel.procs.values()) {
    const url = workerUrl(proc);
    if (url) owners.set(url, proc);
  }
  // A synchronous guest can hold up collection until it exits. Bound the
  // wait for Activity and doctor, and never publish a late result.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let snapshot: MemoryBreakdown;
  try {
    snapshot = await Promise.race([
      measure(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('No memory estimate after 30 seconds. Try again when busy programs finish.')), 30_000);
      }),
    ]);
  } finally { clearTimeout(timer); }
  const sizes = new Map<string, number>();
  let page = 0;
  for (const entry of snapshot.breakdown) {
    if (entry.attribution.length !== 1) continue;
    const { scope, url } = entry.attribution[0];
    if (scope === 'Window') page += entry.bytes;
    if (scope !== 'DedicatedWorkerGlobalScope' || !url || !owners.has(url)) continue;
    sizes.set(url, (sizes.get(url) ?? 0) + entry.bytes);
  }
  const workers: { pid: number; bytes: number }[] = [];
  for (const [url, proc] of owners) {
    if (kernel.procs.get(proc.pid) !== proc || workerUrl(proc) !== url) continue;
    const bytes = sizes.get(url);
    if (bytes === undefined) { samples.delete(proc); continue; }
    samples.set(proc, { url, bytes, at: Date.now() });
    workers.push({ pid: proc.pid, bytes });
  }
  return { total: snapshot.bytes, page, workers };
}
