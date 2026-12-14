/**
 * node --expose-gc, or v8.setFlagsFromString('--expose-gc'), gives the program a gc() (a no-op
 * here): Qwen Code's entry sets the flag and reads it back with vm.runInNewContext('gc'), and
 * stopped at once with "gc is not defined".
 */
import { describe, it, expect } from 'vitest';
import { createTestShell, run } from './helpers';

describe('node --expose-gc', () => {
  it('v8.setFlagsFromString defines gc, which vm contexts see', async () => {
    const { shell } = await createTestShell();
    const r = await run(shell, `node -e "require('v8').setFlagsFromString('--expose-gc'); const g = require('vm').runInNewContext('gc'); g(); console.log(typeof g)"`);
    expect(r.exitCode).toBe(0);
    expect(r.output).toContain('function');
    const next = await run(shell, 'node -e "console.log(typeof gc, typeof globalThis.gc)"');
    expect(next.output).toContain('undefined undefined');
  });

  it('the --expose-gc option defines it too', async () => {
    const { shell } = await createTestShell();
    const r = await run(shell, `node --expose-gc -e "gc(); console.log(typeof gc)"`);
    expect(r.exitCode).toBe(0);
    expect(r.output).toContain('function');
    const next = await run(shell, 'node -e "console.log(typeof gc, typeof globalThis.gc)"');
    expect(next.output).toContain('undefined undefined');
  });
});
