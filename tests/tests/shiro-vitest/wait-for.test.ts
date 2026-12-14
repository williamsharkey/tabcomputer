import { describe, it, expect } from 'vitest';
import { createTestShell, run } from './helpers';
import { waitForFileCmd, waitForPortCmd } from '@shiro/commands/wait-for';
import { iframeServer } from '@shiro/iframe-server';

async function setup() {
  const { shell, fs } = await createTestShell();
  shell.commands.register(waitForPortCmd);
  shell.commands.register(waitForFileCmd);
  return { shell, fs };
}

describe('wait for a preview or a file', () => {
  it('handles a late listener, an existing one and a closed port', async () => {
    const { shell } = await setup();
    const pending = run(shell, 'wait-for-port 18623 2000');
    await new Promise(r => setTimeout(r, 20));
    const close = iframeServer.serve(18623, () => ({ body: 'ready' }));
    try {
      expect((await pending).exitCode).toBe(0);
      expect((await run(shell, 'wait-for-port 18623 0')).exitCode).toBe(0);
    } finally { close(); }
    expect((await run(shell, 'wait-for-port 18623 5')).exitCode).toBe(1);
  });

  it('resolves relative names and detects atomic renames', async () => {
    const { shell, fs } = await setup();
    await fs.writeFile('/tmp/before', 'abc');
    const pending = run(shell, 'cd /tmp && wait-for-file after 2000');
    await new Promise(r => setTimeout(r, 20));
    await fs.rename('/tmp/before', '/tmp/after');
    expect((await pending).exitCode).toBe(0);
    expect((await run(shell, 'wait-for-file /tmp/after 0')).exitCode).toBe(0);
    expect((await run(shell, 'wait-for-file /tmp/before 0')).exitCode).toBe(1);
  });

  it('rejects invalid ports and deadlines', async () => {
    const { shell } = await setup();
    for (const cmd of ['wait-for-port 65536', 'wait-for-port 0', 'wait-for-file x -1', 'wait-for-file x infinity']) {
      expect((await run(shell, cmd)).exitCode).toBe(2);
    }
  });
});
