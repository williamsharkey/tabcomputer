import type { Command, CommandContext } from './index';
import build from '../../build-number.txt?raw';
import { canBlock } from '../kernel/channel';
import { nodeWorkerAvailable } from '../node-worker/boot';
import { guestInfo } from '../guest';

export function manualPreinstall(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).get('preinstall') === 'manual';
}

// A host can supply a dedicated local diagnostic endpoint. Never ping a
// configured HTTP server or echo anything the endpoint sends back.
let diagnosticPort: MessagePort | null = null;
let sequence = 0;
export function setDiagnosticPort(port: MessagePort | null): void { diagnosticPort = port; }

async function localPing(port: MessagePort | null) {
  if (!port) return 'unavailable';
  const id = ++sequence;
  return new Promise<'ok' | 'unreachable'>(resolve => {
    const finish = (status: 'ok' | 'unreachable') => {
      clearTimeout(timer);
      port.removeEventListener('message', reply);
      port.removeEventListener('messageerror', fail);
      resolve(status);
    };
    const fail = () => finish('unreachable');
    const reply = (event: MessageEvent) => {
      const msg = event.data;
      if (msg?.id === id && msg.jsonrpc === '2.0') finish(msg.error || !('result' in msg) ? 'unreachable' : 'ok');
    };
    const timer = setTimeout(fail, 500);
    port.addEventListener('message', reply);
    port.addEventListener('messageerror', fail);
    try {
      port.start();
      port.postMessage({ jsonrpc: '2.0', id, method: 'ping' });
    } catch { fail(); }
  });
}

function duration(start: string, end: string) {
  const mark = (name: string) => globalThis.performance?.getEntriesByName?.('shiro:' + name, 'mark')?.at(-1)?.startTime;
  const a = mark(start), b = mark(end);
  return a === undefined || b === undefined || b < a ? null : Math.round(b - a);
}

async function storage(ctx: CommandContext) {
  const fs = ctx.fs;
  let estimate: StorageEstimate | undefined;
  try { estimate = await globalThis.navigator?.storage?.estimate?.(); } catch { /* no storage access */ }
  const state = fs.storageLost ? 'lost' : fs.storageFull ? 'full' : fs.storageThrottled ? 'retrying'
    : estimate?.quota === undefined ? 'unavailable' : 'available';
  return { state, usage: estimate?.usage ?? null, quota: estimate?.quota ?? null,
    pendingWrites: fs.pendingWrites ?? null, pendingBytes: fs.pendingBytes ?? null };
}

/** No dynamic imports. Only fixed fields, booleans, enums and measurements. */
export async function offlineDoctor(ctx: CommandContext): Promise<number> {
  if (ctx.args.some(a => !['--embed', '--offline', '--json'].includes(a))) {
    ctx.stderr = 'usage: doctor --embed --offline --json\n';
    return 2;
  }
  const guest = guestInfo();
  const blocking = canBlock();
  const node = nodeWorkerAvailable(ctx.env, ctx.terminal) ? 'worker' : 'page';
  const worker = typeof Worker === 'function';
  const [volume, localMcp] = await Promise.all([storage(ctx), localPing(diagnosticPort)]);
  ctx.stdout = JSON.stringify({
    version: 1, build: build.trim(),
    bootMs: { terminal: duration('terminal:start', 'terminal:ready'), desktop: duration('desktop:start', 'desktop:end') },
    capabilities: { isolated: globalThis.crossOriginIsolated === true, sharedArrayBuffer: typeof SharedArrayBuffer === 'function', worker, blocking },
    runtime: { node, claudeVm: node, wasi: worker && blocking === 'sab' ? 'worker' : 'page',
      x86: worker && blocking === 'sab' ? 'worker' : 'interpreter', pyodide: worker ? 'worker' : 'unavailable' },
    storage: volume, localMcp,
    policy: { guest: !!guest, noNetwork: !!guest?.noNetwork, ephemeral: !!guest?.ephemeral,
      manualPreinstall: manualPreinstall(), requireWorker: ctx.env.TABCOMPUTER_REQUIRE_WORKER === '1' },
  }) + '\n';
  return 0;
}

export function offlineRequested(args: string[]): boolean {
  return args.includes('--offline') || args.includes('--embed') || args.includes('--json');
}

export function withOfflineDoctor(command: Command): Command {
  return { ...command, exec: ctx => offlineRequested(ctx.args) ? offlineDoctor(ctx) : command.exec(ctx) };
}
