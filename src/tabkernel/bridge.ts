/**
 * Claude Code across the two kernels (tabkernel, docs/TABKERNEL.md).
 *
 * `claude` typed in a Linux window is a host command (the guest's
 * /run/kw/bin/claude): the window lends its screen to tabcomputer's own
 * terminal, which runs Claude Code on the page's JavaScript engine (its
 * fast start and typing), in the same folder. Claude Code's Bash tool runs
 * in Linux: CLAUDE_CODE_SHELL is `tabkernel-bash`, a builtin that runs the
 * guest's bash with the same arguments, folder and environment and streams
 * its output back. The home folder (/home/user) is the same files on both
 * sides (tabfs.ts, mounted over the guest's home), so Claude's file tools
 * on the page and its commands in Linux see one project, and the snapshot
 * and status files the Bash tool writes are where Claude Code reads them.
 */
import type { HostCommandContext } from 'unkernel/web';
import type { Command } from '../commands/index';
import type { FileSystem } from '../filesystem';
import { BUILTIN_SHIM_INTERP } from '../path-shims';
import { flushTabFs } from './tabfs';
import { lastTypedLinuxView } from './views';

/** The folder both kernels share, at the same path */
export const SHARED_HOME = '/home/user';
/** CLAUDE_CODE_SHELL: a builtin's shim file (its name has "bash" in it, as Claude Code requires) */
export const BASH_BRIDGE = '/usr/libexec/tabkernel/tabkernel-bash';
/** CLAUDE_CODE_TMPDIR: the Bash tool's status files, in the shared folder */
export const BRIDGE_TMP = `${SHARED_HOME}/.cache/tabkernel/tmp`;

const shared = (path: string) => path === SHARED_HOME || path.startsWith(SHARED_HOME + '/');
const quote = (s: string) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** The bridge's file and folders in tabcomputer's file system (before Claude Code starts) */
export async function installBridge(fs: FileSystem): Promise<void> {
  const shim = `#!${BUILTIN_SHIM_INTERP}\n# The kernel runs tabcomputer's builtin tabkernel-bash for this path: bash in tabkernel's Linux.\n`;
  await fs.mkdir('/usr/libexec/tabkernel', { recursive: true });
  if ((await fs.readFile(BASH_BRIDGE, 'utf8').catch(() => null)) !== shim) await fs.writeFile(BASH_BRIDGE, shim, { mode: 0o755 });
  await fs.mkdir(BRIDGE_TMP, { recursive: true });
}

/** What Claude Code gets on top of its terminal's environment */
export const claudeBridgeEnv = (): Record<string, string> => ({ CLAUDE_CODE_SHELL: BASH_BRIDGE, CLAUDE_CODE_TMPDIR: BRIDGE_TMP });

/** The environment a command in the guest gets: the caller's, without the page's own variables, with the guest's PATH and home */
export function guestEnv(env: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (/^(TABCOMPUTER_|SHIRO_|BUN_|LD_|NODE_OPTIONS$|NODE_PATH$|PATH$|HOME$|SHELL$|USER$|LOGNAME$|PWD$|OLDPWD$|SHLVL$|_$)/.test(k)) continue;
    out[k] = v;
  }
  out.PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
  out.HOME = SHARED_HOME;
  out.USER = out.LOGNAME = 'user';
  out.SHELL = '/bin/bash';
  return out;
}

/**
 * tabkernel-bash ARGS: bash ARGS in Linux, in the caller's folder (the shared
 * home; elsewhere the home itself), its output streamed back, its status ours.
 * `--version` answers here, for Claude Code's check of the shell.
 */
export const tabkernelBashCmd: Command = {
  name: 'tabkernel-bash',
  description: "bash in tabkernel's Linux (Claude Code's Bash tool there; docs/TABKERNEL.md)",
  async exec(ctx) {
    if (ctx.args[0] === '--version') { ctx.stdout = 'GNU bash, version 5.2.37(1)-release (aarch64-unknown-linux-gnu), in tabkernel\n'; return 0; }
    const { bootLinux } = await import('./vm');
    let m;
    try { m = await bootLinux({ fs: ctx.fs }); } catch (e) { ctx.stderr = `tabkernel-bash: ${(e as Error).message}\n`; return 126; }
    const cwd = shared(ctx.cwd) ? ctx.cwd : SHARED_HOME;
    const p = await m.vm.spawn('bash', ctx.args, { pty: false, cwd, env: guestEnv(ctx.env) });
    ctx.onKill?.((sig) => { p.kill(sig === 9 ? 'KILL' : sig === 2 ? 'INT' : sig === 1 ? 'HUP' : 'TERM'); return true; });
    // stdin: what the caller pipes in (Claude Code's Bash tool gives none)
    const w = p.stdin.getWriter();
    let ended = false;
    const feed = (async () => {
      if (ctx.stdinIsTTY === false && ctx.stdinStream) {
        for (;;) {
          const chunk = await ctx.stdinStream.read();
          if (chunk === null || ended) break;
          await w.write(chunk);
        }
      } else if (ctx.stdinIsTTY === false && ctx.stdin) {
        await w.write(ctx.stdin);
      }
      await w.close();
    })().catch(() => {});
    const pump = async (r: ReadableStream<Uint8Array>, bytes?: (b: Uint8Array) => void, text?: (s: string) => void, sink?: 'stdout' | 'stderr') => {
      const d = new TextDecoder();
      const reader = r.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (bytes) bytes(value);
        else if (text) text(d.decode(value, { stream: true }));
        else if (sink) ctx[sink] += d.decode(value, { stream: true });
      }
    };
    await Promise.all([
      pump(p.stdout, ctx.stdoutBytes, ctx.streamStdout, 'stdout'),
      pump(p.stderr, ctx.stderrBytes, ctx.streamStderr, 'stderr'),
    ]);
    const end = await p.ended.catch(() => null) as { type?: string; code?: number; signal?: number | string } | null;
    ended = true;
    void feed;
    // What the command wrote is in tabcomputer's files before Claude Code reads them
    await flushTabFs();
    if (end?.type === 'exit') return end.code ?? 0;
    return 128 + (typeof end?.signal === 'number' ? end.signal : 15);
  },
};

/**
 * The guest's `claude`: Claude Code on the page, in the Linux window it was
 * typed in, in the same folder (which must be in the shared home).
 */
export function claudeHostCommand(fs: FileSystem) {
  return async (c: HostCommandContext): Promise<number> => {
    const say = async (s: string) => { const w = c.stderr.getWriter(); await w.write(s.replace(/\n/g, '\r\n')); w.releaseLock(); };
    if (!c.isTTY.stdout || !c.isTTY.stdin) {
      await say('claude: run it in a Linux window (it takes over that window while it runs).\n');
      return 1;
    }
    if (!shared(c.cwd)) {
      await say(`claude: run it in ${SHARED_HOME} or a folder in it: that folder is the same files in Linux and in tabcomputer, where Claude Code runs.\n`);
      return 1;
    }
    const view = lastTypedLinuxView();
    if (!view?.runTab) { await say('claude: no Linux window to run it in.\n'); return 1; }
    await installBridge(fs);
    const line = ['claude', ...c.args].map(quote).join(' ');
    return view.runTab(line, c.cwd, claudeBridgeEnv());
  };
}
