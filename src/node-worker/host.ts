import { keepIdleWorkers, registerIdlePool } from '../workspace-activity';
import { isEmbedded } from '../embedded';
/**
 * The page's side of node as a kernel guest (by default; TABCOMPUTER_NODE_WORKER=0 opts out):
 * `node` runs as a kernel process whose program is a Worker (guest.ts), so
 * its files and children are real syscalls and its *Sync child_process
 * calls really block. Needs a blocking channel (a cross-origin isolated
 * page); otherwise node runs in the page as before.
 */
import guestURL from './guest-entry.ts?worker&url';
import { networkMode } from '../net-mode';
import type { CommandContext } from '../commands/index';
import * as A from '../kernel/abi';
import { BufferFile, type OpenFile } from '../kernel/fd';
import type { Kernel, Runner } from '../kernel/kernel';
import { attachThread, measuredWorker, workerRunner, type GuestThread, type GuestWorker } from '../kernel/worker-host';
import { installNodeWorkerBoot, nodeWorkerFactory, nodeWorkerMode } from './boot';
import { isStartMessage } from '../kernel/channel';
import { getShiroOrigin } from '../utils/shiro-origin';

/** (guest.ts writes it; the value only, so the page doesn't load the guest's code) */
const EXITING_MARK = 0x45584954;
import type { Process } from '../kernel/process';
import { writeClipboard } from '../utils/clipboard';
import { PAGE_CALL, pageCallServer } from '../claude-vm/addons/bridge';

export { setNodeWorkerFactory, nodeWorkerMode } from './boot';

function createNodeWorker(): GuestWorker {
  const factory = nodeWorkerFactory();
  if (factory) return factory();
  // The browser: a module worker built from guest-entry.ts (vite bundles it)
  return measuredWorker(guestURL, 'node');
}

/** A guest on a terminal started a server: its preview pane, as for node in the page */
function openPreview(port: number): void {
  if (typeof document === 'undefined') return;
  setTimeout(() => {
    import('../iframe-server').then(({ iframeServer }) => {
      if (!iframeServer.isPortInUse(port)) return; // gone already (a script that starts a server, uses and closes it)
      return import('../split-view').then(({ createSplitView }) => createSplitView({ port, direction: 'right', title: `Server :${port}` }));
    }).catch(() => { /* no desktop to show it in */ });
  }, 1000);
}

/**
 * The page's side of a node guest worker (the process's main thread or a
 * worker_threads thread): its preview pane, the filesystem's changes once it
 * watches, and the threads it starts (each a guest of its own, attached to
 * the process; their messages pass through here).
 */
function wire(w: GuestWorker, proc: Process, kernel: Kernel): void {
  let watching = false;
  let watchingTty = false;
  const sockets: (() => void)[] = [];
  const unwatchSockets = () => { for (const off of sockets.splice(0)) off(); };
  proc.onTerminate(unwatchSockets);
  const threads = new Map<number, GuestThread>();
  const toGuest = (m: unknown) => { try { w.postMessage(m); } catch { /* gone */ } };
  // (calls from claude --vm's addon stand-ins; a recording the process leaves running stops with it)
  const pageCalls = pageCallServer(toGuest);
  proc.onTerminate(() => pageCalls.close());
  w.onMessage((m: any) => {
    switch (m?.type) {
      case PAGE_CALL:
        void pageCalls.serve(m);
        return;
      case 'node-guest-listen':
        if (typeof m.port === 'number') openPreview(m.port);
        return;
      case 'node-guest-clipboard':
        // (pbcopy, xclip, wl-copy from the guest: the page's clipboard)
        if (typeof m.text === 'string') void writeClipboard(m.text); // (kept and retried on focus when refused)
        return;
      case 'node-guest-net-watch': {
        unwatchSockets();
        if (proc.exiting || !Array.isArray(m.fds)) return;
        const wake = () => {
          unwatchSockets();
          toGuest({ type: 'node-guest-net-ready', pid: proc.pid });
        };
        for (const fd of new Set<number>(m.fds)) {
          const file = proc.fds.get(fd);
          if (!file || file.kind !== 'socket' || file.poll(A.POLLIN)) { wake(); break; }
          sockets.push(file.onReady(() => { if (file.poll(A.POLLIN)) wake(); }));
        }
        return;
      }
      case 'node-guest-tty-watch': {
        if (watchingTty || proc.exiting) return;
        const input = proc.fds.get(0);
        if (input?.kind !== 'pty') return;
        watchingTty = true;
        const wake = () => toGuest({ type: 'node-guest-tty-ready', pid: proc.pid });
        // The same pty also announces writes to stdout. Wake only for input.
        const ready = () => { if (input.poll(A.POLLIN)) wake(); };
        proc.onTerminate(input.onReady(ready));
        proc.onTerminate(proc.addSignalListener(wake));
        ready();
        return;
      }
      case 'node-guest-watch': {
        // fs.watch in the guest: the filesystem's changes (every process's writes) go to it
        if (watching || !kernel.fs) return;
        watching = true;
        // (with when it happened: it reaches the guest later than the guest's own reads see it)
        const off = kernel.fs.onChange((event, path, newPath, detail) => toGuest({ type: 'node-guest-fs', event, path, newPath, detail: { ...detail, at: performance.timeOrigin + performance.now() } }));
        proc.onTerminate(off);
        return;
      }
      case 'node-guest-thread': {
        const id = m.id as number;
        let exited = false;
        const ev = (kind: string, value?: unknown) => {
          if (exited) return;
          if (kind === 'exit') { exited = true; threads.delete(id); }
          toGuest({ type: 'node-guest-thread-ev', id, kind, value });
        };
        let th: GuestThread;
        try {
          th = attachThread(kernel, proc, () => {
            const tw = createNodeWorker();
            wire(tw, proc, kernel);
            tw.onMessage((o: any) => { if (o?.type === 'node-thread-out') ev(o.kind, o.value); });
            return tw;
          }, {
            dataSize: 1 << 20,
            startData: { embedded: isEmbedded(), pageOrigin: getShiroOrigin(), networkMode: networkMode(), nodeThread: { file: m.file, eval: m.eval, workerData: m.workerData, argv: m.argv, env: m.env, threadId: m.threadId, stdout: m.stdout, stderr: m.stderr } },
          });
        } catch (e: any) {
          ev('error', { message: String(e?.message ?? e) });
          ev('exit', 1);
          return;
        }
        threads.set(id, th);
        ev('online');
        // A thread says when it exits, after its last messages; one that was killed doesn't
        void th.exited.then((code) => setTimeout(() => ev('exit', code ?? 1), 200));
        return;
      }
      case 'node-guest-thread-post':
        try { threads.get(m.id)?.worker.postMessage({ type: 'node-guest-parent-msg', value: m.value }); } catch { /* gone */ }
        return;
      case 'node-guest-thread-kill':
        threads.get(m.id)?.terminate();
        return;
    }
  });
}

/**
 * Finished guests' workers, kept for the next node: a worker that ended its
 * guest cleanly (exit_group, then back to its event loop: 'node-guest-idle')
 * runs the next one with its module and transform caches warm (claude's 13 MB
 * cli.js transforms once, as in the page) and no Worker start-up. One that
 * was killed, or doesn't come back within a second, is terminated.
 */
interface Pooled {
  w: GuestWorker;
  lease: Lease | null;
  /** terminate() came; waiting for the guest to say it's idle */
  returning: ReturnType<typeof setTimeout> | null;
  /** In the pool: when it goes unused for POOL_IDLE_MS it is terminated */
  idleTimer?: ReturnType<typeof setTimeout>;
  /** This worker compiled Claude Code's modules, or ran `claude` (module-store.ts) */
  claudeWarm?: boolean;
  /** Stay in the pool this long instead of POOL_IDLE_MS */
  holdMs?: number;
}
interface Lease { msg: ((m: unknown) => void)[]; err: ((e: unknown) => void)[]; exit: ((c: number) => void)[] }
const idle: Pooled[] = [];
const MAX_IDLE = 2;
/**
 * How long a pooled worker waits for the next node: it keeps the last program's heap
 * (an exited claude --vm's ~150 MB) until it runs another one or the idle time ends.
 * A worker that holds Claude Code's compiled modules stays longer, so the next
 * `claude` does not compile them again, and is dropped when the page goes away.
 */
let POOL_IDLE_MS = 120_000;
/** How long a Claude Code worker stays ready while the tab is open */
const CLAUDE_HOLD_MS = 30 * 60 * 1000;
/** (tests) */
export function setNodeWorkerPoolIdleMs(ms: number): void { POOL_IDLE_MS = ms; }

let pageHideHooked = false;
function hookPageHide(): void {
  if (pageHideHooked || typeof window === 'undefined') return;
  pageHideHooked = true;
  window.addEventListener('pagehide', () => {
    for (const p of [...idle]) if (p.claudeWarm) discard(p);
  });
}

/** `claude` and its module warm-up keep the worker (warm.ts, claude.ts) */
function noteClaude(p: Pooled, env?: Record<string, string | undefined>): void {
  if (env?.TABCOMPUTER_CLAUDE_BUILD !== 'vm' && env?.TABCOMPUTER_CLAUDE_WARM !== '1') return;
  p.claudeWarm = true;
  p.holdMs = Math.max(p.holdMs ?? 0, CLAUDE_HOLD_MS);
  hookPageHide();
}

/** Into the pool (or gone, when it is full). A warm Claude worker takes a cold one's place. */
function pool(p: Pooled): void {
  if (!keepIdleWorkers()) { discard(p); return; }
  if (idle.length >= MAX_IDLE) {
    const victim = p.claudeWarm ? idle.findIndex((x) => !x.claudeWarm) : -1;
    if (victim < 0) { discard(p); return; }
    discard(idle[victim]);
  }
  idle.push(p);
  clearTimeout(p.idleTimer);
  const ms = p.holdMs && p.holdMs > POOL_IDLE_MS ? p.holdMs : POOL_IDLE_MS;
  p.idleTimer = setTimeout(() => discard(p), ms);
}

function discard(p: Pooled): void {
  if (p.returning) clearTimeout(p.returning);
  p.returning = null;
  clearTimeout(p.idleTimer);
  p.lease = null;
  const i = idle.indexOf(p);
  if (i >= 0) idle.splice(i, 1);
  try { void p.w.terminate(); } catch { /* gone */ }
}

function pooledWorker(env?: Record<string, string | undefined>): Pooled {
  let reused: Pooled | undefined;
  // The next `claude` takes the worker that already compiled its modules
  if (env?.TABCOMPUTER_CLAUDE_BUILD === 'vm') {
    const i = idle.findIndex((p) => p.claudeWarm);
    if (i >= 0) reused = idle.splice(i, 1)[0];
  }
  if (!reused) reused = idle.pop();
  if (reused) {
    clearTimeout(reused.idleTimer);
    noteClaude(reused, env);
    return reused;
  }
  const p: Pooled = { w: createNodeWorker(), lease: null, returning: null };
  noteClaude(p, env);
  const giveBack = () => {
    if (p.returning) clearTimeout(p.returning);
    p.returning = null;
    if (idle.includes(p)) return;
    pool(p);
  };
  p.w.onMessage((m: any) => {
    if (m?.type === 'node-guest-idle') { if (p.returning) giveBack(); return; }
    p.lease?.msg.forEach((cb) => cb(m));
  });
  p.w.onError((e) => { const l = p.lease; discard(p); l?.err.forEach((cb) => cb(e)); });
  p.w.onExit?.((c) => { const l = p.lease; discard(p); l?.exit.forEach((cb) => cb(c)); });
  return p;
}

/** Terminate the idle workers (tests swapping the worker factory) */
export function drainNodeWorkerPool(): void {
  for (const p of [...idle]) discard(p);
}

registerIdlePool('node', () => {
  const count = idle.length;
  drainNodeWorkerPool();
  return count;
});

/** One process's use of a pooled worker, as the GuestWorker workerRunner drives */
function lease(p: Pooled): GuestWorker {
  const l: Lease = { msg: [], err: [], exit: [] };
  p.lease = l;
  let sab: SharedArrayBuffer | null = null;
  return {
    memoryUrl: p.w.memoryUrl,
    postMessage: (m) => { if (isStartMessage(m)) sab = m.sab; p.w.postMessage(m); },
    onMessage: (cb) => { l.msg.push(cb); },
    onError: (cb) => { l.err.push(cb); },
    onExit: (cb) => { l.exit.push(cb); },
    // The process is over: back to the pool if the guest ended itself, else gone
    terminate: () => {
      if (p.lease !== l) return;
      p.lease = null;
      // A guest that ended itself (its mark in the channel) is back at its event loop in a moment
      // and takes the next start message then: lend it at once. Any other waits for 'idle', or goes.
      const w = sab ? new Int32Array(sab) : null;
      if (w && Atomics.load(w, w.length - 1) === EXITING_MARK) { pool(p); return; }
      p.returning = setTimeout(() => discard(p), 1000);
    },
  };
}

const transformInstalled = new WeakSet<Kernel>();

/**
 * SYS_shiro_transform: TypeScript/JSX through the page's esbuild, for a guest
 * that must have it at once (Bun.Transpiler's transformSync in claude --vm):
 * the guest blocks while the page compiles.
 */
export function installNodeSyscalls(kernel: Kernel): void {
  if (transformInstalled.has(kernel)) return;
  transformInstalled.add(kernel);
  kernel.registerSyscalls([A.SYS_shiro_transform], async (_proc, _nr, args, data) => {
    let req: { code: string; loader: string };
    try { req = JSON.parse(A.decodeText(data.slice(0, Math.min(args[0], data.length)))); } catch { return -A.EINVAL; }
    if (typeof req?.code !== 'string' || !['js', 'jsx', 'ts', 'tsx'].includes(req.loader)) return -A.EINVAL;
    let reply: unknown;
    try {
      const { withEsbuild } = await import('../commands/build');
      const r = await withEsbuild((e) => e.transform(req.code, { loader: req.loader as 'ts', format: 'esm', target: 'esnext', jsx: 'transform', logLevel: 'silent' }));
      reply = { code: r.code };
    } catch (e: any) {
      const errs = Array.isArray(e?.errors) && e.errors.length ? e.errors : [{ text: e?.message ?? String(e) }];
      reply = { errors: errs.map((x: any) => ({ message: x.text, line: x.location?.line, column: x.location?.column })) };
    }
    const out = new TextEncoder().encode(JSON.stringify(reply));
    if (out.length > data.length) return -A.E2BIG;
    data.set(out);
    return out.length;
  });
}

/** The kernel Runner: the process's program is a node guest worker */
export function nodeWorkerRunner(): Runner {
  return (proc, kernel) => (installNodeSyscalls(kernel), workerRunner((p) => {
    const w = lease(pooledWorker(p.env));
    wire(w, p, kernel);
    return w;
  }, { dataSize: 1 << 20, startData: { embedded: isEmbedded(), pageOrigin: getShiroOrigin(), networkMode: networkMode() } })(proc, kernel));
}

/** `#!/usr/bin/env node`, `#!/usr/bin/env -S node --flag`, `#!/usr/local/bin/node`: the flags after node, or null */
export function nodeShebangArgs(head: string): string[] | null {
  if (!head.startsWith('#!')) return null;
  const words = head.slice(2).split('\n')[0].replace(/\r$/, '').trim().split(/\s+/);
  let i = 0;
  if (/^\/(usr\/)?bin\/env$/.test(words[0])) {
    i = 1;
    if (words[1] === '-S') i = 2;
  }
  return /^(\/(usr\/)?(local\/)?bin\/)?node$/.test(words[i] ?? '') && (i > 0 || words[i].startsWith('/')) ? words.slice(i + 1) : null;
}

/**
 * The kernel's node loader (boot.ts calls it once the flag is on): `node` by
 * name or in a bin directory, or a `#!...node` script, runs the guest itself:
 * its fds are the node's stdio and it is the process its parent waits for.
 * A packaged node on PATH, or no node builtin, leaves it to the other loaders.
 */
export async function nodeLoader(path: string, proc: Process, k: Kernel): Promise<Runner | null> {
  if (!nodeWorkerMode(proc.env) || !k.shell?.commands.get('node')) return null;
  const fs = k.fs;
  const base = path.slice(path.lastIndexOf('/') + 1);
  if (base === 'node' && (!path.includes('/') || /^\/(usr\/)?(local\/)?bin\/node$/.test(path))) {
    if (fs && (await import('../pkg-manager')).packageShadows(fs).has('node')) return null;
    return nodeWorkerRunner();
  }
  if (!fs || !path.includes('/')) return null;
  let flags: string[] | null;
  try {
    const abs = fs.resolvePath(path, proc.cwd);
    const raw = await fs.readFile(abs);
    const head = typeof raw === 'string' ? raw.slice(0, 256) : A.decodeText(raw.subarray(0, 256));
    flags = nodeShebangArgs(head);
  } catch { return null; }
  if (!flags || (await import('../pkg-manager')).packageShadows(fs).has('node')) return null;
  const run = nodeWorkerRunner();
  return (p, kk) => {
    p.argv = ['node', ...flags!, path, ...p.argv.slice(1)];
    return run(p, kk);
  };
}

/** A kernel that may not have booted with node-worker (tests' kernels): its loader and socket syscalls */
export function installNodeLoader(kernel: Kernel): void {
  installNodeWorkerBoot(kernel);
  // the guest's sockets are kernel sockets (the page's kernel has them from boot)
  void import('../kernel/net').then((n) => { if (!n.netStackOf(kernel)) n.installNet(kernel); });
}

/** `node ARGS` from the shell as a kernel process: a foreground job on the terminal's pty, or on the shell's stdio */
export async function runNodeInWorker(ctx: CommandContext): Promise<number> {
  const argv = ['node', ...ctx.args];
  // (not the shell's own __PIPE_STDIN: process.ts)
  const env = { ...ctx.env };
  delete env.__PIPE_STDIN;
  const { kernelForContext } = await import('../wasi/run-command');
  installNodeLoader(kernelForContext(ctx)); // node that this node starts runs as a guest too
  const term = ctx.terminal;
  const toTerminal = !!term && ctx.stdoutIsTTY !== false;
  const readStdin = (ctx as any).readStdin as (() => Promise<string>) | undefined;
  // (a lazy stdin that isn't the terminal is read before the program starts)
  if (!ctx.stdin && readStdin && !(toTerminal && term!.tty)) ctx.stdin = await readStdin();
  if (toTerminal && term!.tty && ctx.shell) {
    const { runKernelPipeline } = await import('../shell-kernel');
    const r = await runKernelPipeline(ctx.shell, [{ argv, run: nodeWorkerRunner() }], {
      stdin: ctx.stdin ? ctx.stdin : undefined,
      captureStdout: false,
      captureStderr: false,
      // (`node x.js 2> f`: stderr where the shell's redirect takes it, not the tty)
      stderrSink: ctx.stderrIsTTY === false ? (ctx.streamStderr ?? ((t) => { ctx.stderr += t; })) : undefined,
      writeStdout: (t) => { ctx.stdout += t; },
      writeStderr: (t) => { ctx.stderr += t; },
      terminal: term,
      command: argv.join(' '),
      cwd: ctx.cwd,
      env,
    });
    return r.exitCode;
  }
  // A shell that is itself a kernel process on a pty (`sh -i` in a tmux pane,
  // tabcomputer#69): node runs on that pty as the shell's foreground job, so it
  // sees a terminal (its REPL, isTTY, raw mode) as any program there does
  const ks = ctx.shell?.kernelStdio;
  if (!term && ks && ctx.shell && ctx.stdinIsTTY && ks.file(0)?.kind === 'pty' && ctx.stdoutIsTTY !== false && !ctx.stdin) {
    const { runKernelPipeline } = await import('../shell-kernel');
    const r = await runKernelPipeline(ctx.shell, [{ argv, run: nodeWorkerRunner() }], {
      captureStdout: false,
      captureStderr: false,
      stderrSink: ctx.stderrIsTTY === false ? (ctx.streamStderr ?? ((t) => { ctx.stderr += t; })) : undefined,
      writeStdout: (t) => { ctx.stdout += t; },
      writeStderr: (t) => { ctx.stderr += t; },
      fds: { 0: ks.file(0)!, 1: ks.file(1)!, ...(ctx.stderrIsTTY === false ? {} : { 2: ks.file(2)! }) },
      command: argv.join(' '),
      cwd: ctx.cwd,
      env,
    });
    return r.exitCode;
  }
  const { SinkFile } = await import('../wasi/stdio');
  const kernel = kernelForContext(ctx);
  const fds: Record<number, OpenFile> = {
    0: new BufferFile(ctx.stdin || '', A.O_RDONLY, { fifo: !!ctx.stdin }),
    // (output as it comes where the shell gives writers for it: a server never ends)
    1: toTerminal
      ? new SinkFile((t) => term!.writeOutput(t.replace(/\r?\n/g, '\r\n')), { tty: true })
      : new SinkFile(ctx.streamStdout ?? ((t) => { ctx.stdout += t; })),
    // (on the terminal as it comes when only stdout is redirected: `node server.js > log`)
    2: term && ctx.stderrIsTTY !== false && !ctx.streamStderr
      ? new SinkFile((t) => term.writeOutput(t.replace(/\r?\n/g, '\r\n')), { tty: true })
      : new SinkFile(ctx.streamStderr ?? ((t) => { ctx.stderr += t; })),
  };
  const proc = kernel.spawn({ path: 'node', argv, env, cwd: ctx.cwd, fds, pgid: 0, run: nodeWorkerRunner() });
  const abort = (ctx.shell as any)?.abortController as AbortController | null | undefined;
  // (the signal the abort names: `kill -TERM` of the job, timeout's; else SIGINT, ^C's)
  const onAbort = () => {
    const sig = (abort?.signal.reason as { signal?: unknown } | undefined)?.signal;
    kernel.kill(-proc.pgid, typeof sig === 'number' ? sig : A.SIGINT);
  };
  abort?.signal.addEventListener('abort', onAbort);
  // This node as an in-page job's only command (`node server.js &`): `kill PID` goes to it,
  // which takes what it listens for (process.on('SIGTERM')), and the job's status is how it
  // ended (shell.ts signalInPageJob; #91)
  const sh = ctx.shell as { execPid?: number; takeSignal?: (sig: number) => boolean } | undefined;
  const takes = sh && sh.execPid !== undefined ? (sig: number) => kernel.kill(proc.pid, sig) === 0 : undefined;
  if (takes) sh!.takeSignal = takes;
  try {
    const status = await proc.wait();
    await kernel.waitpid(proc.pid, A.WNOHANG);
    return A.shellExitCode(status);
  } finally {
    abort?.signal.removeEventListener('abort', onAbort);
    if (takes && sh!.takeSignal === takes) delete sh!.takeSignal;
  }
}
