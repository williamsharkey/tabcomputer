import type { Command } from './index';
import { iframeServer } from '../iframe-server';

function waitFor(kind: 'port' | 'file'): Command {
  const name = 'wait-for-' + kind;
  return {
    name, description: 'Wait for a ' + (kind === 'port' ? 'preview server to listen' : 'file to exist'),
    async exec(ctx) {
      const [target, ms = '30000'] = ctx.args;
      const port = Number(target);
      const timeout = Number(ms);
      if (!target || ctx.args.length > 2 || !/^\d+$/.test(ms) || timeout > 2147483647 ||
          (kind === 'port' && (!/^\d+$/.test(target) || port < 1 || port > 65535))) {
        ctx.stderr += `usage: ${name} ${kind === 'port' ? 'PORT' : 'PATH'} [ms]\n`;
        return 2;
      }
      const path = ctx.fs.resolvePath(target, ctx.cwd);
      const signal = (ctx.shell.abortController ?? ctx.shell.inheritedAbort)?.signal;
      if (signal?.aborted) return 130;
      const ready = () => kind === 'port' ? iframeServer.isPortInUse(port) : ctx.fs.exists(path);
      if (!timeout) {
        if (await ready()) return 0;
      } else {
        const status = await new Promise<number>(resolve => {
          const finish = (code: number) => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
            unsubscribe();
            resolve(code);
          };
          const abort = () => finish(130);
          const timer = setTimeout(() => finish(1), timeout);
          const check = async () => { if (await ready()) finish(0); };
          // Subscribe before checking so a file created during the lookup isn't missed.
          const unsubscribe = kind === 'port'
            ? iframeServer.onPortChange((p, up) => { if (p === port && up) finish(0); })
            : ctx.fs.onChange((_, p, dest) => {
                if (p === path || dest === path || (dest && path.startsWith(dest + '/'))) void check();
              });
          signal?.addEventListener('abort', abort);
          void check();
        });
        if (status !== 1) return status;
      }
      ctx.stderr += `${name}: timed out after ${timeout} ms waiting for ${target}\n`;
      return 1;
    },
  };
}

export const waitForPortCmd = waitFor('port');
export const waitForFileCmd = waitFor('file');
