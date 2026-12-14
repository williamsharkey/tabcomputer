import { it, expect, afterEach, vi } from 'vitest';
import { createTestShell, run } from './helpers';
import { doctorCmd } from '@shiro/commands/doctor';
import { setDiagnosticPort, withOfflineDoctor } from '@shiro/commands/doctor-offline';
import { nodeCmd } from '@shiro/commands/jseval/node-cmd';
import { claudeCmd } from '@shiro/commands/claude';
import { nodeWorkerAvailable } from '@shiro/node-worker/boot';

afterEach(() => {
  setDiagnosticPort(null);
  vi.unstubAllGlobals();
});

it('reports only local state with storage denied, and handles a lost local MCP port', async () => {
  const { shell } = await createTestShell();
  const fetch = vi.fn(() => { throw Error('network attempt'); });
  const load = vi.fn(doctorCmd.exec);
  shell.commands.register(withOfflineDoctor({ ...doctorCmd, exec: load }));
  shell.env.PRIVATE_NAME = 'planted-account-name';
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('navigator', { storage: { estimate: async () => { throw Error('planted-storage-value'); } } });
  const { port1, port2 } = new MessageChannel();
  try {
    setDiagnosticPort(port1);
    port2.onmessage = ({ data }) => {
      port2.postMessage({ jsonrpc: '2.0', id: data.id, result: { secret: 'planted-mcp-value' } });
    };
    for (const expected of ['ok', 'unreachable', 'unavailable']) {
      const { output, exitCode } = await run(shell, 'doctor --embed --offline --json');
      expect(exitCode).toBe(0);
      expect(output).not.toMatch(/planted|https?:|sessionId|AGENT_NAME|\/home\//);
      expect(JSON.parse(output)).toMatchObject({
        version: 1, build: expect.any(String), localMcp: expected,
        storage: { state: 'unavailable', quota: null }, bootMs: { terminal: null, desktop: null },
        capabilities: { blocking: expect.any(String) }, runtime: { node: expect.any(String) },
      });
      if (expected === 'ok') port2.close();
      else setDiagnosticPort(null);
    }
    expect(load).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally { port1.close(); port2.close(); }
});

it('refuses a required worker before loading a script or installing Claude, leaving the shell usable', async () => {
  const { shell } = await createTestShell();
  shell.commands.register(nodeCmd);
  shell.commands.register(claudeCmd);
  shell.commands.register(doctorCmd);
  shell.env.TABCOMPUTER_NODE_WORKER = '0';
  shell.env.TABCOMPUTER_REQUIRE_WORKER = '1';
  expect(nodeWorkerAvailable(shell.env)).toBe(false);
  expect(JSON.parse((await run(shell, 'doctor --offline --json')).output).runtime.node).toBe('page');
  for (const cmd of ['node -e "console.log(123456)"', 'claude --vm', 'claude --npm']) {
    const r = await run(shell, cmd);
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain('worker is required');
    expect(r.output).not.toContain('123456');
  }
  expect((await run(shell, 'echo ready')).output.trim()).toBe('ready');
});
