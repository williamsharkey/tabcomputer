/**
 * tabkernel (docs/TABKERNEL.md): a real Linux kernel beside tabcomputer's own.
 * unkernel (https://github.com/pithings/unkernel, its SDK MIT, the kernel
 * GPL-2.0) runs Debian arm64 in Web Workers: the kernel compiled to
 * WebAssembly, user space on its arm64 emulator. One machine per tab, booted
 * on first use:
 *   - the root is Debian's image from /unkernel/TAG/debian.erofs (server.mjs,
 *     read with range requests), under an overlay whose changes live on the
 *     data disk, kept in OPFS (IndexedDB where OPFS is refused) and held by
 *     one tab at a time (a Web Lock); another tab boots without it;
 *   - the network is server.mjs's /wisp, the TCP relay's policy for Wisp;
 *   - /home/user is tabcomputer's own /home/user, served over 9p (tabfs.ts),
 *     and `claude` there runs Claude Code on this page (bridge.ts).
 * The SDK is a lazy chunk: nothing loads until the Linux app or `linux` asks.
 */
import type { BootProgress, CreateKernelOptions, DiskSpec, HostCommand, KernelHandle, NetSpec } from 'unkernel/web';
import type { FileSystem } from '../filesystem';

/** unkernel's release: the npm package (package.json) and the GitHub release its images come from */
export const UNKERNEL_RELEASE = 'v0.3.0-261130-3ef745b';
export const UNKERNEL_DISTRO = 'debian';

export interface LinuxMachine {
  vm: KernelHandle;
  /** What the boot could not have: no data disk (another tab holds it), no network. Sentences. */
  notes: string[];
  cpus: number;
  memoryMiB: number;
  bootMs: number;
}

export interface BootOptions {
  onProgress?: (line: string) => void;
  /** tabcomputer's files: the shared home (/home/user) is mounted from them, and `claude` comes to the page */
  fs?: FileSystem;
}

type Sdk = typeof import('unkernel/web');

let sdkLoad: Promise<Sdk> | null = null;
/** The SDK chunk (src/tabkernel only). */
export const loadSdk = (): Promise<Sdk> => (sdkLoad ??= import('unkernel/web'));

let machine: Promise<LinuxMachine> | null = null;
let current: LinuxMachine | null = null;
const commands = new Map<string, HostCommand>();
const listeners = new Set<(m: LinuxMachine | null) => void>();

/** The machine if it has booted (no boot). */
export function linuxMachine(): LinuxMachine | null {
  return current;
}

/** Called when the machine boots or stops. */
export function onLinuxMachine(cb: (m: LinuxMachine | null) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * A host command for the guest: /run/kw/bin/NAME, first on its PATH. Added
 * now if the machine runs, else when it boots.
 */
export function addLinuxCommand(name: string, handler: HostCommand): void {
  commands.set(name, handler);
  current?.vm.addCommand(name, handler).catch(() => {});
}

/** Why this browser can't run it, or null. */
export async function linuxBlocker(): Promise<string | null> {
  if (typeof Worker === 'undefined') return 'this browser has no Web Workers';
  if (typeof (WebAssembly as { Suspending?: unknown }).Suspending !== 'function') {
    return 'this browser lacks WebAssembly JSPI (it needs Chrome or Edge 137 or later, Firefox 153 or later, or Safari 27 or later)';
  }
  const sdk = await loadSdk();
  const support = await sdk.checkSupport();
  return support.ok ? null : support.problems.join('; ');
}

/** Boot the machine once per tab; later calls get the same one. */
export function bootLinux(opts: BootOptions = {}): Promise<LinuxMachine> {
  if (!machine) {
    machine = boot(opts).then((m) => {
      current = m;
      for (const cb of listeners) cb(m);
      m.vm.exited.then(() => {
        current = null; machine = null;
        for (const cb of listeners) cb(null);
      }, () => {});
      return m;
    }, (e) => { machine = null; throw e; });
  }
  return machine;
}

/** Wisp over the relay: a day-long token (server.mjs /tcp/token?use=wisp), or null where the server has no relay. */
async function wispUrl(): Promise<string | null> {
  try {
    const r = await fetch('/tcp/token?use=wisp', { method: 'POST' });
    if (!r.ok) return null;
    const { token } = await r.json() as { token?: string };
    if (!token) return null;
    const u = new URL('/wisp', location.href);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.searchParams.set('t', token);
    return u.href;
  } catch {
    return null;
  }
}

/** Hold the data disk's lock for the life of the page, or false when another tab has it. */
function takeDiskLock(): Promise<boolean> {
  const locks = (navigator as { locks?: LockManager }).locks;
  if (!locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    locks.request('tabkernel-data', { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      // Held until the page goes away
      return lock ? new Promise<void>(() => {}) : undefined;
    }).catch(() => resolve(false));
  });
}

/** CPUs for the guest: up to 4, one fewer than the host has, 1 where the page isn't cross-origin isolated. */
export function guestCpus(hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 1, isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated): number {
  if (!isolated) return 1;
  return Math.max(1, Math.min(4, (hw || 2) - 1));
}

/** Guest memory: 1 GiB, 512 MiB on a device that reports 4 GB or less. */
export function guestMemoryMiB(deviceMemory = (typeof navigator !== 'undefined' ? (navigator as { deviceMemory?: number }).deviceMemory : undefined)): number {
  return deviceMemory !== undefined && deviceMemory <= 4 ? 512 : 1024;
}

async function boot(opts: BootOptions): Promise<LinuxMachine> {
  const t0 = performance.now();
  const say = opts.onProgress ?? (() => {});
  const blocker = await linuxBlocker();
  if (blocker) throw new Error(`Linux can't start here: ${blocker}.`);
  const sdk = await loadSdk();
  const notes: string[] = [];

  const [wisp, ownDisk, opfs] = await Promise.all([wispUrl(), takeDiskLock(), sdk.opfsAvailable().catch(() => false)]);
  const net: NetSpec | undefined = wisp ? { kind: 'net', backend: { kind: 'wisp', servers: wisp } } : undefined;
  if (!net) notes.push('The guest has no network: this server has no relay.');
  let disks: DiskSpec[];
  if (ownDisk) {
    disks = [{ kind: 'data', template: 'bundled', mode: 'persistent', backend: opfs ? 'opfs' : 'idb', optional: true }];
  } else {
    disks = [{ kind: 'data', template: 'bundled', mode: 'snapshot', backend: 'idb', optional: true }];
    notes.push('Another tab has the Linux disk, so changes in this tab are lost when it closes.');
  }

  const cpus = guestCpus();
  const memoryMiB = guestMemoryMiB();
  let lastStage = '';
  const options: CreateKernelOptions = {
    worker: true,
    cpus: cpus > 1 ? cpus : undefined,
    memoryMiB,
    distro: new URL(`/unkernel/${UNKERNEL_RELEASE}/${UNKERNEL_DISTRO}.erofs`, location.href).href,
    disks,
    net,
    vsock: true,
    commands: Object.fromEntries(commands),
    log: (m: string) => { if (/error|fail|refus/i.test(m)) console.warn('[tabkernel]', m); },
    onProgress: (p: BootProgress) => {
      const stage = (p as { stage?: string }).stage ?? '';
      if (stage && stage !== lastStage) { lastStage = stage; say(stageText(stage)); }
    },
  } as CreateKernelOptions;
  if (opts.fs) {
    const { claudeHostCommand, installBridge } = await import('./bridge');
    await installBridge(opts.fs).catch(() => {});
    commands.set('claude', claudeHostCommand(opts.fs));
    options.commands = Object.fromEntries(commands);
  }
  const vm = await sdk.createKernel(options);
  if (opts.fs) {
    const { tabFs } = await import('./tabfs');
    const { SHARED_HOME } = await import('./bridge');
    try {
      await vm.mount(SHARED_HOME, tabFs(opts.fs, SHARED_HOME));
    } catch (e) {
      notes.push(`The home folder is not shared with tabcomputer this time: ${(e as Error).message}`);
    }
  }
  // The guest's console is the kernel log; terminals are their own ptys (spawn)
  vm.onOutput?.(() => {});
  return { vm, notes, cpus, memoryMiB, bootMs: Math.round(performance.now() - t0) };
}

function stageText(stage: string): string {
  switch (stage) {
    case 'worker': return 'Starting the kernel worker';
    case 'download': return 'Downloading the Linux kernel';
    case 'compile': return 'Compiling the kernel';
    case 'compiled': return 'Compiled the kernel';
    case 'memory': return 'Allocating memory';
    case 'instantiate': return 'Loading the kernel';
    case 'start': return 'Starting Linux';
    default: return stage;
  }
}
