/**
 * doctor (alias tabinfo) — one report to paste into a bug report: the
 * deploy, the browser, the x86 engine, the internet relay, sign-ins,
 * Debian, storage, upgradable packages and the kernel, each line OK, WARN
 * or FAIL. Never prints
 * a token or other secret.
 */

import type { Command, CommandContext } from './index';
import { offlineDoctor, offlineRequested } from './doctor-offline';
import buildNumber from '../../build-number.txt?raw';

export type Status = 'OK' | 'WARN' | 'FAIL' | 'INFO';
export interface Check { label: string; status: Status; detail: string }

const g = globalThis as any;
const ms = (t0: number) => `${Math.round(performance.now() - t0)} ms`;
const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e8 ? 1 : 0)} MB`;

/** `fn`, or a FAIL/WARN line when it throws or takes longer than `timeoutMs` */
async function guard(label: string, fn: () => Promise<Check | Check[]>, timeoutMs = 8000): Promise<Check[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const r = await Promise.race([
      fn(),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`no answer in ${timeoutMs / 1000} s`)), timeoutMs); }),
    ]);
    return Array.isArray(r) ? r : [r];
  } catch (e: any) {
    return [{ label, status: 'FAIL', detail: String(e?.message ?? e) }];
  } finally {
    clearTimeout(timer);
  }
}

async function buildCheck(): Promise<Check> {
  const host = g.location?.host ?? '(no page)';
  let ui = 'terminal';
  try { ui = (await import('../ui-mode')).uiMode(); } catch { /* not a page */ }
  let deploy = '';
  let status: Status = 'OK';
  try {
    const r = await fetch('/deployed.txt', { cache: 'no-store' });
    const text = r.ok ? (await r.text()).trim() : '';
    // (a dev server answers unknown paths with the app's index.html)
    const page = typeof __BUILD_SHA__ === 'string' ? __BUILD_SHA__ : '';
    if (/^[0-9a-f]{7,40}$/.test(text)) {
      deploy = ` · deploy ${text.slice(0, 12)}`;
      // This tab was loaded before the server's latest deploy: reload to get it
      // (its engine files may be newer than the code that loads them: tabcomputer#18)
      if (page && page !== text) { deploy = ` · this tab ${page.slice(0, 12)}, server ${text.slice(0, 12)}: x86 programs may fail until you reload this tab`; status = 'WARN'; }
    }
    else { deploy = ' · no /deployed.txt (dev server?)'; status = 'WARN'; }
  } catch {
    deploy = ' · /deployed.txt unreachable';
    status = 'WARN';
  }
  return { label: 'build', status, detail: `#${buildNumber.trim()}${deploy} · ${host} · ${ui} UI` };
}

function browserChecks(): Check[] {
  const coi = g.crossOriginIsolated;
  const ua = g.navigator?.userAgent ?? 'unknown';
  return [
    coi === undefined
      ? { label: 'isolation', status: 'INFO', detail: 'not a browser page' }
      : coi
        ? { label: 'isolation', status: 'OK', detail: 'crossOriginIsolated (SharedArrayBuffer, threads, x86 programs)' }
        : { label: 'isolation', status: 'FAIL', detail: 'not crossOriginIsolated: x86 (Blink) programs and threads cannot run; check COOP/COEP headers' },
    { label: 'browser', status: 'INFO', detail: ua },
  ];
}

async function engineCheck(ctx: CommandContext): Promise<Check> {
  const blink = await import('../x86-engine/blink');
  const fork = ctx.env.BLINK_SAME_INSTANCE_FORK;
  const forkMode = fork === undefined ? 'on (default)' : fork === '0' ? 'off (BLINK_SAME_INSTANCE_FORK=0)' : `on (BLINK_SAME_INSTANCE_FORK=${fork})`;
  if (!blink.blinkSupported()) return { label: 'x86 engine', status: 'FAIL', detail: `Blink can't run here (needs SharedArrayBuffer); same-instance fork ${forkMode}` };
  let build = '';
  try {
    const r = await fetch(blink.blinkAssetUrl('blink.wasm'), { cache: 'force-cache' });
    if (r.ok) {
      const bytes = new Uint8Array(await r.arrayBuffer());
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      build = ` · blink.wasm ${mb(bytes.length)} sha256 ${[...digest.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    } else build = ` · blink.wasm: HTTP ${r.status}`;
  } catch (e: any) {
    build = ` · blink.wasm unreadable (${e?.message ?? e})`;
  }
  // Run a program, not just read the engine: a static x86-64 exit(0)
  let run = '';
  let ran = false;
  try {
    const path = `/tmp/doctor-exit0-${Date.now()}`;
    await ctx.fs.writeFile(path, exitZeroElf(), { mode: 0o755 } as any);
    const { runIn } = await import('./doctor-agents');
    const t0 = Date.now();
    const r = await runIn(ctx, path, 15_000);
    await ctx.fs.unlink(path).catch(() => {});
    ran = r.code === 0;
    run = ran ? ` · a static program ran (exit 0, ${Date.now() - t0} ms)` : ` · a static exit(0) program exited ${r.code}${r.out.trim() ? `: ${r.out.trim().slice(0, 120)}` : ''}`;
  } catch (e: any) {
    run = ` · a static exit(0) program didn't finish (${e?.message ?? e})`;
  }
  return { label: 'x86 engine', status: !ran ? 'FAIL' : build.includes('sha256') ? 'OK' : 'WARN', detail: `Blink${build}${run} · same-instance fork ${forkMode}` };
}

/** The smallest static x86-64 Linux program: exit(0) (one PT_LOAD of 129 bytes at 0x400000). */
export function exitZeroElf(): Uint8Array {
  const code = [0xb8, 60, 0, 0, 0, 0x31, 0xff, 0x0f, 0x05]; // mov eax,60 (exit); xor edi,edi; syscall
  const b = new Uint8Array(64 + 56 + code.length);
  const v = new DataView(b.buffer);
  b.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]); // ELF, 64-bit, little-endian, version 1
  v.setUint16(16, 2, true); // ET_EXEC
  v.setUint16(18, 62, true); // EM_X86_64
  v.setUint32(20, 1, true);
  v.setBigUint64(24, 0x400000n + 120n, true); // entry
  v.setBigUint64(32, 64n, true); // phoff
  v.setUint16(52, 64, true); // ehsize
  v.setUint16(54, 56, true); // phentsize
  v.setUint16(56, 1, true); // phnum
  v.setUint32(64, 1, true); // PT_LOAD
  v.setUint32(68, 5, true); // R+X
  v.setBigUint64(80, 0x400000n, true); // vaddr
  v.setBigUint64(88, 0x400000n, true); // paddr
  v.setBigUint64(96, BigInt(b.length), true); // filesz
  v.setBigUint64(104, BigInt(b.length), true); // memsz
  v.setBigUint64(112, 0x1000n, true); // align
  b.set(code, 120);
  return b;
}

async function relayChecks(ctx: CommandContext): Promise<Check[]> {
  const signin = await import('../net-signin');
  const out: Check[] = [];
  const own = signin.ownRelay();
  const cred = signin.networkCredential();
  // 1. the token the kernel's sockets need
  const t0 = performance.now();
  try {
    const url = own ? own.tokenUrl : '/tcp/token';
    if (!url) out.push({ label: 'relay token', status: 'OK', detail: `own relay ${own!.url} (no token URL)` });
    else {
      // As the kernel asks (relayToken): without the sign-in, and with it only after a 401
      const ask = (withCred: boolean) => fetch(url, { method: 'POST', credentials: own ? 'omit' : 'same-origin', ...(withCred ? { headers: { Authorization: `Bearer ${cred}` } } : {}) });
      let r = await ask(false);
      if (r.status === 401 && cred && (own ? own.sendSignin === true : true)) r = await ask(true);
      // A 2xx is not a relay by itself: a server without one answers this path with the app shell
      const issued = r.ok && typeof (await r.clone().json().catch(() => null))?.token === 'string';
      const why = r.status === 401 ? ' (sign in to use the internet: the globe icon in the menu bar)'
        : r.status === 404 ? ' (this server has no internet relay)'
        : r.ok && !issued ? ' but no token (this server has no internet relay: the path answered with something else)' : '';
      out.push({ label: 'relay token', status: issued ? 'OK' : r.status === 401 ? 'WARN' : 'FAIL', detail: `${own ? `own relay ${own.url}: ` : ''}POST ${url} → ${r.status}${why}, ${ms(t0)}` });
    }
  } catch (e: any) {
    out.push({ label: 'relay token', status: 'FAIL', detail: `request failed: ${e?.message ?? e}` });
  }
  // 2. a TCP connection through the kernel's network stack, as programs make them
  out.push(...await guard('tcp connect', async () => {
    const { kernelForContext } = await import('../wasi/run-command');
    const net = await import('../kernel/net');
    const abi = await import('../kernel/abi');
    const stack = net.netStackOf(kernelForContext(ctx)) ?? net.netStack;
    const s = stack.socket(abi.AF_INET, abi.SOCK_STREAM);
    if (typeof s === 'number') return { label: 'tcp connect', status: 'FAIL', detail: `socket() → ${net.errnoName(-s)}` };
    const t1 = performance.now();
    try {
      const r = await (s as InstanceType<typeof net.KSocket>).connectHost('example.com', 443);
      return r < 0
        ? { label: 'tcp connect', status: 'FAIL', detail: `example.com:443 → ${net.errnoName(-r)} after ${ms(t1)}` }
        : { label: 'tcp connect', status: 'OK', detail: `example.com:443 connected in ${ms(t1)}` };
    } finally {
      void s.close();
    }
  }, 10_000));
  return out;
}

async function githubLogin(token: string): Promise<{ login?: string; status: number }> {
  const { ghApi } = await import('./gh');
  const r = await ghApi(token, 'GET', '/user');
  return { login: r.status === 200 ? r.data?.login : undefined, status: r.status };
}

async function signInChecks(ctx: CommandContext): Promise<Check[]> {
  const out: Check[] = [];
  const signin = await import('../net-signin');
  const netTok = signin.networkCredential();
  const { getToken } = await import('./gh');
  const ghTok = getToken(ctx);
  // One /user lookup per distinct token
  const logins = new Map<string, Promise<{ login?: string; status: number }>>();
  const who = (t: string) => { if (!logins.has(t)) logins.set(t, githubLogin(t)); return logins.get(t)!; };
  if (!netTok) out.push({ label: 'network', status: 'INFO', detail: 'not signed in (the internet relay may ask)' });
  else {
    const r = await who(netTok).catch(() => ({ status: 0 } as { login?: string; status: number }));
    out.push(r.login
      ? { label: 'network', status: 'OK', detail: `signed in as ${r.login}` }
      : { label: 'network', status: 'WARN', detail: `a saved sign-in that GitHub doesn't accept (HTTP ${r.status || 'error'}): sign in again` });
  }
  if (!ghTok) out.push({ label: 'github', status: 'INFO', detail: 'gh: not logged in (the globe icon in the menu bar, or gh auth login)' });
  else {
    const r = await who(ghTok).catch(() => ({ status: 0 } as { login?: string; status: number }));
    out.push(r.login
      ? { label: 'github', status: 'OK', detail: `gh: logged in to github.com as ${r.login}` }
      : { label: 'github', status: 'FAIL', detail: `gh: token rejected (HTTP ${r.status || 'error'}): sign in again with the globe icon in the menu bar, or gh auth login` });
  }
  const { hasClaudeCredentials } = await import('../claude-signin');
  out.push(await hasClaudeCredentials(ctx.fs)
    ? { label: 'claude', status: 'OK', detail: 'signed in' }
    : { label: 'claude', status: 'INFO', detail: 'not signed in (claude login)' });
  return out;
}

async function debianCheck(ctx: CommandContext): Promise<Check> {
  const { ROOTFS_STATE } = await import('../debian/rootfs');
  try {
    const raw = await ctx.fs.readFile(ROOTFS_STATE);
    const st = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    return { label: 'debian', status: 'OK', detail: `Debian ${st.version} (${st.suite}, snapshot ${st.snapshot}), installed ${new Date(st.installedAt).toISOString().slice(0, 10)}` };
  } catch {
    return { label: 'debian', status: 'INFO', detail: 'not installed (debian install)' };
  }
}

/** Installed prebuilt packages against the index (no network: the index is local) */
export async function packagesCheck(ctx: CommandContext): Promise<Check> {
  const { readStatus, outdatedPackages } = await import('../pkg-manager');
  const installed = Object.keys(await readStatus(ctx.fs)).length;
  if (!installed) return { label: 'packages', status: 'INFO', detail: 'no prebuilt packages installed (pkg available)' };
  const out = await outdatedPackages(ctx.fs);
  if (!out.length) return { label: 'packages', status: 'OK', detail: `${installed} installed, all at the index versions` };
  const broken = out.filter((o) => o.broken).length;
  return {
    label: 'packages', status: 'WARN',
    detail: `${out.length} upgradable (pkg upgrade): ${out.map((o) => `${o.name} ${o.installed} → ${o.available}`).join(', ')}${broken ? ` · ${broken} known broken, upgraded at boot` : ''}`,
  };
}

export async function storageCheck(ctx: CommandContext): Promise<Check> {
  // The filesystem's IndexedDB was deleted under this page (tabcomputer#71)
  const lost = ctx.fs.storageLost;
  const pending = `${ctx.fs.pendingWrites} pending writes (${ctx.fs.pendingBytes} bytes)`;
  if (lost) {
    const at = new Date(lost.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return {
      label: 'storage', status: 'FAIL',
      detail: `browser storage was deleted at ${at} (${lost.reason}): files not in memory read as EIO, ${pending} held in memory only; save what you need before reloading (tabcomputer#71)`,
    };
  }
  const st = g.navigator?.storage;
  if (ctx.fs.storageFull) {
    return { label: 'storage', status: 'FAIL', detail: `browser storage is full · ${pending}. Free space to resume writes.` };
  }
  if (ctx.fs.storageThrottled) {
    return {
      label: 'storage', status: 'WARN',
      detail: `browser storage refused a large commit · ${pending}. tabcomputer will retry. Keep this tab open until the writes finish.`,
    };
  }
  if (!st?.estimate) return { label: 'storage', status: 'INFO', detail: `StorageManager unavailable · ${pending}` };
  const [est, persisted] = await Promise.all([st.estimate(), st.persisted?.().catch(() => false) ?? false]);
  const used = est.usage ?? 0;
  const quota = est.quota ?? 0;
  const frac = quota ? used / quota : 0;
  // What a lost filesystem had installed and this one lacks (src/install-inventory.ts)
  const offer = await import('../install-inventory').then((m) => m.reinstallOffer(ctx.fs)).catch(() => null);
  const again = offer ? [...offer.commands, ...(offer.signins.includes('claude') ? ['claude (sign in again)'] : [])] : [];
  const lostBefore = again.length
    ? ` · the filesystem before this one was lost; to put back what it had: ${again.join(' ; ')}`
    : ctx.fs.previousVolumeLost ? ' · the filesystem before this load was lost' : '';
  return {
    label: 'storage',
    status: frac > 0.9 ? 'FAIL' : frac > 0.75 || !persisted || again.length ? 'WARN' : 'OK',
    detail: `${mb(used)} of ${mb(quota)} (${(frac * 100).toFixed(1)}%)${await snapshotsPart()} · ${persisted ? 'persisted' : NOT_PERSISTED}${lostBefore} · ${pending}`,
  };
}

/**
 * What the snapshots of started GUI apps take of that (src/gui/snapshot.ts):
 * the bytes stored, the cap, and the apps. '' when there are none (the
 * database is not made just to say so).
 */
async function snapshotsPart(): Promise<string> {
  try {
    const idb = g.indexedDB as IDBFactory | undefined;
    const dbs = await idb?.databases?.();
    if (!dbs?.some((d) => d.name === 'tabcomputer-gui-snapshots')) return '';
    const { snapshotUsage } = await import('../gui/snapshot');
    const u = await snapshotUsage();
    if (!u.apps.length) return '';
    return `, of which app snapshots ${mb(u.total)} of at most ${mb(u.cap)} (${u.apps.map((a) => `${a.app} ${mb(a.stored)}`).join(', ')})`;
  } catch { return ''; }
}

/** What "not persisted" costs and what to do about it (tabcomputer#71) */
const NOT_PERSISTED = 'not persisted: the browser may delete every file here when the disk runs low, with no warning. To keep them, bookmark this site or install it as an app, then run: doctor --persist';

/**
 * `doctor --persist`: ask the browser to keep this site's storage, and say
 * what it answered. Chrome decides by itself (a bookmarked, installed or
 * often-used site gets it); Firefox asks the person.
 */
async function persistStorage(ctx: CommandContext): Promise<number> {
  const st = g.navigator?.storage;
  if (!st?.persist) { ctx.stderr = 'doctor: this browser has no persistent storage to ask for\n'; return 1; }
  const { requestPersistentStorage } = await import('../storage');
  if (await requestPersistentStorage('doctor --persist', true)) {
    ctx.stdout = 'Storage is persistent: the browser will not delete this site\'s files to free space.\n';
    return 0;
  }
  ctx.stdout = 'The browser did not grant persistent storage, so it may still delete every file here when the disk runs low.\n'
    + 'Chrome and Edge grant it to a site that is bookmarked, installed as an app (the install icon in the address bar) or used often; Firefox asks you.\n'
    + 'Do one of those and run doctor --persist again. Until then, keep copies of what matters outside the tab (git push, Files → Download).\n';
  return 1;
}

async function kernelCheck(ctx: CommandContext): Promise<Check> {
  const { kernelForContext } = await import('../wasi/run-command');
  const k = kernelForContext(ctx);
  const procs = [...k.procs.values()].filter((p) => p.alive).length;
  const mem = g.performance?.memory;
  const heap = mem ? ` · page JS heap ${mb(mem.usedJSHeapSize)} of ${mb(mem.jsHeapSizeLimit)}` : '';
  const high = mem && (await import('../watchdog')).heapPressure(mem.usedJSHeapSize, mem.jsHeapSizeLimit);
  const advice = high ? ' · Memory is high. Save your work before reloading.' : '';
  return { label: 'kernel', status: high ? 'WARN' : 'OK', detail: `${procs} process${procs === 1 ? "" : "es"}${heap}${advice}` };
}

/** How long plain doctor waits for the agent probes (their own timeouts add up to more) */
const AGENTS_WAIT_MS = 45_000;

/** Every check, in report order (each one guarded: a failure is a line, never a crash) */
export async function runDoctorChecks(ctx: CommandContext): Promise<Check[]> {
  const parts = await Promise.all([
    guard('build', buildCheck),
    Promise.resolve(browserChecks()),
    guard('x86 engine', () => engineCheck(ctx)),
    guard('relay', () => relayChecks(ctx), 15_000),
    guard('sign-in', () => signInChecks(ctx)),
    guard('debian', () => debianCheck(ctx)),
    guard('packages', () => packagesCheck(ctx)),
    guard('storage', () => storageCheck(ctx)),
    guard('kernel', () => kernelCheck(ctx)),
    guard('agents', async () => {
      const { agentChecks, agentSummary } = await import('./doctor-agents');
      // A loaded page can take longer than this: summarize what finished, never drop the line
      const partial: Check[] = [];
      let timer: ReturnType<typeof setTimeout> | undefined;
      const all = await Promise.race([agentChecks(ctx, { into: partial }), new Promise<null>((r) => { timer = setTimeout(() => r(null), AGENTS_WAIT_MS); })]);
      clearTimeout(timer);
      return all ? agentSummary(all) : agentSummary(partial, `no answer in ${AGENTS_WAIT_MS / 1000} s`);
    }, AGENTS_WAIT_MS + 5_000),
  ]);
  return parts.flat();
}

export function formatChecks(checks: Check[]): string {
  const w = Math.max(...checks.map((c) => c.label.length));
  // One line per check, whatever a detail quotes (a probe's stack trace, a program's output)
  const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ⏎ ').trim();
  return checks.map((c) => `${c.status.padEnd(4)}  ${c.label.padEnd(w)}  ${oneLine(c.detail)}`).join('\n') + '\n';
}

export const doctorCmd: Command = {
  name: 'doctor',
  description: 'Check this tab (deploy, browser, engine, network, sign-ins, storage) for a bug report',
  async exec(ctx) {
    if (ctx.args[0] === '--help' || ctx.args[0] === '-h') {
      ctx.stdout = 'Usage: doctor [--agents | --persist | --memory | --embed --offline --json]\n--memory estimates worker memory for ps, top and Activity. It can take up to 30 seconds.\nThe offline report uses local measurements only.\n\nPrints the deploy, browser, x86 engine, internet relay, sign-ins, Debian,\nstorage, upgradable packages, kernel and agent-readiness state, one OK/WARN/FAIL line each, to\npaste into a bug report. No tokens or secrets are printed. Also: tabinfo\n\n--agents: what agent CLIs (Claude Code, Codex) need, step by step, through\nboth runtimes: a native x86-64 probe under Blink and the Node runtime\n(mkdir -p 0700, O_EXCL + rename, stat/lstat/fstat, realpath, a child\nsh -c with output to a file), `node -v` and `node -e` on their own, and the\nnative claude binary\'s --version. A failing node probe runs again with\nstdin on /dev/null, which tells a terminal (stdin) problem from the rest.\n\n--persist: ask the browser to keep this site\'s storage (it may otherwise\ndelete every file when the disk runs low), and say what it answered.\n';
      return 0;
    }
    if (ctx.args[0] === '--memory') {
      const { kernelForContext } = await import('../wasi/run-command');
      const { sampleWorkers } = await import('../kernel/worker-memory');
      const checks = await guard('memory', async (): Promise<Check[]> => {
        const memory = await sampleWorkers(kernelForContext(ctx));
        if (!memory) return [{ label: 'memory', status: 'INFO', detail: 'This browser does not expose worker memory estimates.' }];
        return [
          { label: 'memory', status: 'INFO', detail: `${mb(memory.total)} in this tab, including ${mb(memory.page)} in windows. Worker estimates expire after two minutes.` },
          ...memory.workers.map(w => ({ label: 'worker', status: 'INFO' as const, detail: `PID ${w.pid}  ${mb(w.bytes)}` })),
        ];
      }, 30_000);
      checks.push({ label: 'file cache', status: 'INFO', detail: mb(ctx.fs.contentCacheBytes) });
      ctx.stdout = formatChecks(checks);
      return checks.some(c => c.status === 'FAIL') ? 1 : 0;
    }
    if (offlineRequested(ctx.args)) return offlineDoctor(ctx);
    if (ctx.args.includes('--persist')) return persistStorage(ctx);
    if (ctx.args.includes('--agents')) {
      const { agentChecks } = await import('./doctor-agents');
      const checks = await guard('agents', () => agentChecks(ctx, { claudeVersion: true }), 120_000);
      ctx.stdout = formatChecks(checks);
      return checks.some((c) => c.status === 'FAIL') ? 1 : 0;
    }
    const checks = await runDoctorChecks(ctx);
    ctx.stdout = formatChecks(checks);
    return checks.some((c) => c.status === 'FAIL') ? 1 : 0;
  },
};

export const tabinfoCmd: Command = { ...doctorCmd, name: 'tabinfo', description: 'Same as doctor' };
