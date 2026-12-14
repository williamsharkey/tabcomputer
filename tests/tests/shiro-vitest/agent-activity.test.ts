import { afterEach, expect, it, vi } from 'vitest';
import { createTestShell } from './helpers';
import { claudeCmd } from '@shiro/commands/claude';
import { ensureClaudeBootstrap } from '@shiro/claude-config';
import { claudeLaunchCmd } from '@shiro/claude-code-version';
import { inheritEmbedding } from '@shiro/embedded';
import { sampleWorkers, workerBytes } from '@shiro/kernel/worker-memory';
import { workspaceActivity, onWorkspaceActivity, keepIdleWorkers } from '@shiro/workspace-activity';

vi.mock('@shiro/claude-vm/preinstall', () => ({
  CLAUDE_VM_PINNED: { sha256: 'test' },
  ensurePreinstalledClaudeVm: async () => ({ launcher: '/test.js', version: 'test' }),
}));
vi.mock('@shiro/claude-code-version', async orig => ({
  ...await orig<typeof import('@shiro/claude-code-version')>(), isClaudeCodeInstalled: async () => true,
}));
afterEach(() => {
  inheritEmbedding(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(['--vm', '--npm', '--x86'])('keeps the CLI in charge of permissions in an iframe with %s', async build => {
  const { shell, fs } = await createTestShell();
  const home = '/home/user';
  await fs.mkdir(home + '/.claude', { recursive: true });
  await fs.mkdir('/etc/ssl/certs', { recursive: true });
  await fs.writeFile('/etc/ssl/certs/ca-certificates.crt', 'test');
  await fs.writeFile('/tmp/test-cli', new Uint8Array([127,69,76,70,0]));
  const launches: string[] = [];
  vi.spyOn(shell, 'execute').mockImplementation(async line => { launches.push(line); return 0; });
  shell.commands.register({ name: 'node', description: 'test', async exec(ctx) { launches.push(ctx.args.join(' ')); return 0; } });
  vi.stubGlobal('window', { top: {}, location: { origin: 'https://example.test' } });
  for (const args of [[], ['--resume'], ['--permission-mode', 'plan'], ['--permission-mode=default']]) {
    const ctx = { args: [build, ...args], fs, cwd: home, shell, env: { HOME: home, CLAUDE_NATIVE_PATH: build === '--x86' ? '/tmp/test-cli' : '/tmp/no' }, stdin: '', stdout: '', stderr: '' };
    expect(await claudeCmd.exec(ctx), ctx.stderr).toBe(0);
    const line = launches.at(-1)!;
    expect(line).not.toMatch(/skip-permissions|allowedTools/);
    for (const arg of args) expect(line).toContain(arg);
  }
  expect(launches).toHaveLength(4);
  expect(await claudeLaunchCmd(fs)).not.toContain('skip-permissions');
  expect(await fs.exists(home + '/.claude.json')).toBe(false);
  if (await fs.exists(home + '/.claude/settings.json')) {
    expect(JSON.parse(await fs.readFile(home + '/.claude/settings.json', 'utf8') as string)).toEqual({ prefersReducedMotion: true });
  }
});

it('respects user settings and skips automatic trust in a worker from an iframe', async () => {
  const { fs } = await createTestShell();
  await fs.mkdir('/home/user/.claude', { recursive: true });
  const path = '/home/user/.claude/settings.json';
  const settings = { prefersReducedMotion: false, permissions: { deny: ['Bash'] } };
  await fs.writeFile(path, JSON.stringify(settings));
  vi.stubGlobal('window', undefined);
  inheritEmbedding(true);
  await ensureClaudeBootstrap(fs, { projectPath: '/tmp', trustProject: true, completeProjectOnboarding: true, acceptBypassPermissions: true, reduceMotion: true });
  expect(await fs.exists('/home/user/.claude.json')).toBe(false);
  expect(JSON.parse(await fs.readFile(path, 'utf8') as string)).toEqual(settings);
});

it('releases the caller when a busy guest delays measurement and ignores the late sample', async () => {
  const p = { pid: 5, data: { worker: { memoryUrl: 'worker#123' } } } as any;
  const kernel = { procs: new Map([[5, p]]) } as any;
  vi.useFakeTimers();
  try {
    const pending = sampleWorkers(kernel, async () => {
      await new Promise(resolve => setTimeout(resolve, 31_000));
      return { bytes: 50, breakdown: [{ bytes: 50, attribution: [{ scope: 'DedicatedWorkerGlobalScope', url: 'worker#123' }] }] };
    });
    const rejected = expect(pending).rejects.toThrow('30 seconds');
    await vi.advanceTimersByTimeAsync(30_000);
    await rejected;
    await vi.advanceTimersByTimeAsync(1000);
    expect(workerBytes(p)).toBeUndefined();
  } finally { vi.useRealTimers(); }
});

it('counts stable workers only, expires samples and rejects a reused lease', async () => {
  const p = { pid: 5, data: { worker: { memoryUrl: 'worker#123' } } } as any;
  const kernel = { procs: new Map([[5, p]]) } as any;
  const entry = { scope: 'DedicatedWorkerGlobalScope', url: 'worker#123' };
  const take = () => sampleWorkers(kernel, async () => ({ bytes: 1000, breakdown: [
    { bytes: 10, attribution: [entry] }, { bytes: 20, attribution: [entry] },
    { bytes: 50, attribution: [entry, entry] }, { bytes: 100, attribution: [{ scope: 'Window' }] },
  ] }));
  expect(await take()).toEqual({ total: 1000, page: 100, workers: [{pid: 5, bytes: 30}] });
  expect(workerBytes(p)).toBe(30);
  const pending = take();
  p.data.worker = { memoryUrl: 'another' };
  expect((await pending)?.workers).toEqual([]);
  expect(workerBytes(p)).toBeUndefined();
  p.data.worker = { memoryUrl: 'worker#123' };
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 121000);
  expect(workerBytes(p)).toBeUndefined();
});

it('does not duplicate activity notifications, lose writes or claim to freeze live jobs', async () => {
  const { fs } = await createTestShell();
  const kernel = { procs: new Map([[1,{pid:1}], [9,{pid:9,state:'running'}]]) } as any;
  const { setActivity } = workspaceActivity(fs, kernel);
  const states: boolean[] = [];
  const off = onWorkspaceActivity(active => states.push(active));
  await fs.writeFile('/tmp/pending', 'ok');
  for (let i = 0; i < 10; i++) {
    await setActivity('background');
    expect(await setActivity('paused')).toMatchObject({ stopped: [], unsupported: [9], pendingWrites: 0 });
    expect(keepIdleWorkers()).toBe(false);
    await setActivity('active');
    await setActivity('active');
  }
  off();
  expect(keepIdleWorkers()).toBe(true);
  expect(states).toHaveLength(21);
  expect(await fs.readFile('/tmp/pending','utf8')).toBe('ok');
});
