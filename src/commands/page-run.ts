import type { CommandContext } from './index';

type Action = (args: string[], timeout?: number) => Promise<string>;

/** Local JS like a node script. Pass argv directly so a selector or value never becomes shell code. */
export async function runSteps(ctx: CommandContext, file: string, act: Action, timeout: number): Promise<number> {
  let step = 0;
  let active = true;
  const signal = (ctx.shell.abortController ?? ctx.shell.inheritedAbort)?.signal;
  const check = () => {
    if (!active || signal?.aborted) throw new Error('stopped');
  };
  const execute = async (name: string, selector: string, fn: () => Promise<string>) => {
    check();
    const label = `${++step} ${name} ${selector}`.trimEnd();
    try {
      const result = await fn();
      ctx.stdout += label + (result ? ' → ' + result.replace(/\s+/g, ' ').slice(0, 200) : '') + '\n';
      return result;
    } catch (e: any) {
      active = false;
      throw new Error(label + ': ' + (e?.message || e));
    }
  };
  // Queue even unawaited actions in script order. Observe rejections immediately
  // and join the queue before reporting success so a failing last step counts.
  let tail = Promise.resolve('');
  const perform = (...args: Parameters<typeof execute>) => {
    tail = tail.then(() => execute(...args));
    void tail.catch(() => {});
    return tail;
  };
  const helpers = {
    click: (s: string) => perform('click', s, () => act(['click', s])),
    fill: (s: string, value: unknown) => perform('fill', s, () => act(['input', s, String(value)])),
    text: (s = 'body') => perform('text', s, () => act(['text', s])),
    waitFor: (s: string, ms = timeout) => perform('waitFor', s, () => act(['wait', s, String(ms)])),
    snap: (s = '') => perform('snap', s, () => act(s ? ['snap', s] : ['snap'])),
    shot: (file = '', s = '') => perform('shot', s, () => act(['shot', ...(file ? [file] : []), ...(s ? ['--selector', s] : [])])),
    goto: (path: string) => perform('goto', path, () => act(['goto', path])),
    reload: () => perform('reload', '', () => act(['reload'])),
    expect: (s: string, expected: string | RegExp) => perform('expect', s, async () => {
      const deadline = Date.now() + timeout;
      for (;;) {
        check();
        const value = await act(['text', s], Math.max(0, deadline - Date.now()));
        if (expected instanceof RegExp) expected.lastIndex = 0;
        if (expected instanceof RegExp ? expected.test(value) : expected === value) return value;
        if (Date.now() >= deadline) throw new Error(`expected ${expected}, got ${JSON.stringify(value.slice(0, 200))}`);
        await new Promise(resolve => setTimeout(resolve, 30));
      }
    }),
  };
  try {
    const source = file === '-' ? ctx.stdin : await ctx.fs.readFile(ctx.fs.resolvePath(file, ctx.cwd), 'utf8') as string;
    if (!source.trim()) throw new Error('provide a script file or pipe steps to page run -');
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    await new AsyncFunction(...Object.keys(helpers), '"use strict";\n' + source)(...Object.values(helpers));
    await tail;
    return 0;
  } catch (e: any) {
    ctx.stderr += 'page run: ' + (e?.message || e) + '\n';
    return signal?.aborted ? 130 : 1;
  } finally { active = false; }
}
