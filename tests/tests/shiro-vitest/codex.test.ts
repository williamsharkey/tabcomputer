import { stageBlocks, type Stage } from '@shiro/fs-stage';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createTestShell, run } from './helpers';
import { ensureCodex, ROOT } from '@shiro/codex/install';
import { codexCmd, installedCodex } from '@shiro/commands/codex';
import { PLATFORM, PATHS, type Files } from '@shiro/codex/release';
import { launchScript, DEV_TOOLS } from '@shiro/desktop/devtools';

vi.mock('@shiro/codex/release', async importOriginal => {
  const release = await importOriginal<typeof import('@shiro/codex/release')>();
  return { ...release, SIZES: Object.fromEntries(release.PATHS.map(path => [path, 4])) };
});
const files = () => Object.fromEntries(PATHS.map(path => [path, new Uint8Array([127,69,76,70])])) as Files;
async function download(_signal: AbortSignal, _say: unknown, stages: Record<keyof Files, Stage>) {
  const data = files();
  for (const path of PATHS) await stageBlocks(stages[path], data[path]);
  return data;
}
const quiet = () => {};
beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('the dock and shell share a launcher and keep an existing custom command and its arguments', async () => {
  const { shell, fs } = await createTestShell();
  shell.commands.register(codexCmd);
  const script = launchScript(DEV_TOOLS.find(t => t.id === 'codex')!);
  expect(script).not.toContain('npm i');
  expect(script).toContain('codex --sandbox');
  await fs.mkdir('/usr/local/bin', {recursive:true});
  await fs.writeFile('/usr/local/bin/codex', '#!/bin/sh\nprintf "%s\\n" "$@"\n', {mode:0o755});
  expect((await run(shell, 'codex --version')).output.trim()).toBe('--version');
  expect((await run(shell, 'codex exec "echo hello" "it\'s here"')).output.trim().split(/\r?\n/)).toEqual(['exec','echo hello',"it's here"]);
});

it('goes directly to the binary next to an existing npm launcher', async () => {
  const { shell, fs } = await createTestShell();
  const base = '/usr/local/lib/node_modules/@openai';
  await fs.mkdir('/usr/local/bin', {recursive:true});
  await fs.mkdir(base + '/codex/bin', {recursive:true});
  await fs.writeFile(base + '/codex/bin/codex.js', 'npm');
  await fs.symlink(base + '/codex/bin/codex.js', '/usr/local/bin/codex');
  const dir = base + '/codex-linux-x64/vendor/' + PLATFORM + '/bin';
  await fs.mkdir(dir, {recursive:true});
  await fs.writeFile(dir + '/codex', 'binary', {mode:0o755});
  expect(await installedCodex({fs,shell})).toEqual({path:dir+'/codex',npm:true});
});

it('uses the complete pinned cache offline and repairs missing files or outdated markers', async () => {
  const { fs } = await createTestShell();
  const get = vi.fn(download);
  const launch = (offline=false) => ensureCodex(fs,quiet,undefined,offline,get);
  await expect(launch(true)).rejects.toThrow('offline');
  expect(get).not.toHaveBeenCalled();
  await launch();
  await launch(true);
  expect(get).toHaveBeenCalledTimes(1);
  await fs.unlink(ROOT+'/codex-path/rg');
  await launch();
  await fs.writeFile(ROOT+'/.ready','old');
  await launch();
  await fs.writeFile(ROOT+'/bin/codex','partial');
  await launch();
  expect(get).toHaveBeenCalledTimes(4);
});

it('shares one download and lets an individual caller cancel', async () => {
  const { fs } = await createTestShell();
  const controller = new AbortController();
  const get = vi.fn(async (...args: Parameters<typeof download>) => {
    controller.abort();
    await Promise.resolve();
    expect(args[0].aborted).toBe(false);
    return download(...args);
  });
  const first = ensureCodex(fs,quiet,controller.signal,false,get);
  const second = ensureCodex(fs,quiet,undefined,false,get);
  await expect(first).rejects.toThrow();
  await second;
  expect(get).toHaveBeenCalledTimes(1);
});

it('does not publish a failed write and allows a clean retry', async () => {
  const { fs } = await createTestShell();
  const get = vi.fn(download);
  // Persist the reservations, then fail when publishing the executable nodes.
  const sync = fs.sync.bind(fs);
  vi.spyOn(fs, 'sync').mockImplementationOnce(sync).mockRejectedValueOnce(new Error('storage full'));
  await expect(ensureCodex(fs,quiet,undefined,false,get)).rejects.toThrow('storage full');
  expect(await fs.exists(ROOT+'/.ready')).toBe(false);
  expect(await fs.exists(ROOT+'/bin/codex')).toBe(false);
  await ensureCodex(fs,quiet,undefined,false,get);
  expect(get).toHaveBeenCalledTimes(2);
});

it('releases a stalled save and does not mark it ready', async () => {
  const { fs } = await createTestShell();
  vi.spyOn(fs, 'storageStalled', 'get').mockReturnValue(true);
  vi.spyOn(fs, 'sync').mockImplementationOnce(() => new Promise<void>(() => {}));
  const get = vi.fn(download);
  await expect(ensureCodex(fs, quiet, undefined, false, get)).rejects.toThrow('storage refused');
  expect(get).not.toHaveBeenCalled();
  expect(await fs.exists(ROOT + '/.ready')).toBe(false);
  expect(await fs.exists(ROOT + '/bin/codex')).toBe(false);
});

it('refuses a page-only launch before downloading anything', async () => {
  const { shell } = await createTestShell();
  shell.commands.register(codexCmd);
  vi.stubGlobal('crossOriginIsolated',false);
  const out = await run(shell,'codex --version');
  expect(out.exitCode).toBe(1);
  expect(out.output).toContain('cross-origin isolated');
});
