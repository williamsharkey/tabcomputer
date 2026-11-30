/**
 * linux (tabkernel, docs/TABKERNEL.md): the real Linux kernel beside
 * tabcomputer's own (src/tabkernel/vm.ts).
 *   linux                 open a Linux window (the desktop), or say how
 *   linux CMD [ARGS...]   run CMD in Linux (bash -c), streaming its output; its status is ours
 *   linux status          whether it runs, its CPUs and memory
 * Linux is part of the tabkernel profile (?profile=tabkernel); elsewhere it says so.
 */
import type { Command } from './index';
import { activeProfile } from '../profile';

const USAGE = `Usage: linux                open a Linux window (Debian on a real Linux kernel, in this tab)
       linux CMD [ARGS...]  run CMD in Linux with bash -c, in /home/user
       linux status         whether Linux runs, with its CPUs and memory
`;

const quote = (s: string) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

export const linuxCmd: Command = {
  name: 'linux',
  description: 'Real Linux (Debian, arm64) on a Linux kernel in this tab: a window, or run a command there',
  async exec(ctx) {
    const a = ctx.args;
    if (a[0] === '-h' || a[0] === '--help' || a[0] === 'help') { ctx.stdout = USAGE; return 0; }
    if (!activeProfile().linux) {
      ctx.stderr = 'linux: Linux runs in the tabkernel profile. Open https://tabcomputer.com/?profile=tabkernel to try it (?profile= with no value goes back).\n';
      return 1;
    }
    const vmMod = await import('../tabkernel/vm');
    if (a[0] === 'status') {
      const m = vmMod.linuxMachine();
      ctx.stdout = m
        ? `Linux runs: ${m.cpus} CPU${m.cpus === 1 ? '' : 's'}, ${m.memoryMiB} MiB, booted in ${(m.bootMs / 1000).toFixed(1)} s.\n${m.notes.map((n) => n + '\n').join('')}`
        : 'Linux is not running. `linux` opens a window and starts it.\n';
      return 0;
    }
    if (!a.length) {
      const { getDesktop } = await import('../desktop/wm');
      const desk = getDesktop();
      if (!desk) { ctx.stderr = 'linux: the Linux window needs the desktop. `linux CMD` runs a command there.\n'; return 1; }
      await desk.openApp('linux');
      return 0;
    }
    const out = (s: string) => (ctx.streamStdout ? ctx.streamStdout(s) : void (ctx.stdout += s));
    const err = (s: string) => (ctx.streamStderr ? ctx.streamStderr(s) : void (ctx.stderr += s));
    let m;
    try {
      m = await vmMod.bootLinux({ fs: ctx.fs, onProgress: (line) => err(`\x1b[2m${line}…\x1b[0m\n`) });
    } catch (e) {
      ctx.stderr += `linux: ${(e as Error).message}\n`;
      return 1;
    }
    const line = a.length === 1 ? a[0] : a.map(quote).join(' ');
    const p = await m.vm.spawn('bash', ['-c', line], { pty: false, cwd: '/home/user' });
    let killed = false;
    ctx.onKill?.((sig) => { killed = true; p.kill(sig === 9 ? 'KILL' : sig === 2 ? 'INT' : 'TERM'); return true; });
    const dec = (write: (s: string) => void, bytes?: (b: Uint8Array) => void) => async (r: ReadableStream<Uint8Array>) => {
      const d = new TextDecoder();
      const reader = r.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (bytes) bytes(value); else write(d.decode(value, { stream: true }));
      }
    };
    const stdin = ctx.stdinIsTTY === false && ctx.stdin ? ctx.stdin : '';
    const w = p.stdin.getWriter();
    (stdin ? w.write(stdin) : Promise.resolve()).then(() => w.close()).catch(() => {});
    await Promise.all([dec(out, ctx.stdoutBytes)(p.stdout), dec(err, ctx.stderrBytes)(p.stderr)]);
    const end = await p.ended.catch(() => null) as { type?: string; code?: number; signal?: number } | null;
    if (end?.type === 'exit') return end.code ?? 0;
    return killed ? 130 : 1;
  },
};
