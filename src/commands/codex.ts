import type { Command, CommandContext } from './index';
import { guestInfo } from '../guest';
import { ensureCodex, ROOT } from '../codex/install';
import { PLATFORM } from '../codex/release';

const quote = (arg: string) => "'" + arg.replace(/'/g, "'\\''") + "'";

export async function installedCodex(ctx: Pick<CommandContext, 'fs' | 'shell'>) {
  const file = await ctx.shell.findExecutableInPath('codex');
  if (!file) return null;
  // Reuse a previous npm install. Only bypass the standard launcher when
  // its own adjacent Linux package is present. Custom scripts stay in charge.
  const real = await ctx.fs.realpath(file).catch(() => file);
  const launcher = '/@openai/codex/bin/codex.js';
  if (real.endsWith(launcher)) {
    const root = real.slice(0, -launcher.length) + '/@openai/codex-linux-x64/vendor/' + PLATFORM;
    if (await ctx.fs.exists(root + '/bin/codex')) return { path: root + '/bin/codex', npm: true };
  }
  return { path: file, npm: false };
}

export const codexCmd: Command = {
  name: 'codex',
  description: 'Run OpenAI Codex (downloaded on first launch)',
  async exec(ctx) {
    const signal = (ctx.shell.abortController ?? ctx.shell.inheritedAbort)?.signal;
    const say = (message: string) => {
      if (ctx.streamStderr) ctx.streamStderr(message + '\n');
      else if (ctx.terminal) ctx.terminal.writeOutput(message + '\r\n');
      else ctx.stderr += message + '\n';
    };
    let target = await installedCodex(ctx);
    if (!target || target.npm) {
      if (typeof Worker !== 'function' || !globalThis.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
        ctx.stderr += 'codex: open tabcomputer in a cross-origin isolated browser tab with worker support.\n';
        return 1;
      }
      const offline = !!guestInfo()?.noNetwork;
      try {
        if (!target) {
          await ensureCodex(ctx.fs, say, signal, offline);
          target = { path: ROOT + '/bin/codex', npm: false };
        }
        if (!offline && !ctx.args.includes('--version') && !ctx.args.includes('--help')) {
          const { ensureCaBundle } = await import('./claude');
          await ensureCaBundle(ctx.fs);
        }
      } catch (error) {
        if (signal?.aborted) return 130;
        ctx.stderr += `codex: setup failed (${String(error)}). Run codex again to retry.\n`;
        return 1;
      }
    }
    if (signal?.aborted) return 130;
    const line = (target.npm ? 'CODEX_MANAGED_BY_NPM=1 ' : '') + [target.path, ...ctx.args].map(quote).join(' ');
    const stdout = ctx.streamStdout ?? ((s: string) => { ctx.stdout += s.replace(/\r\n/g, '\n'); });
    const stderr = ctx.streamStderr ?? ((s: string) => { ctx.stderr += s.replace(/\r\n/g, '\n'); });
    if (ctx.stdinReadable || ctx.liveStdin) return ctx.shell.executeWithStdinOf(ctx, line, stdout, stderr);
    return ctx.shell.execute(line, stdout, stderr, false, ctx.terminal, true);
  },
};
