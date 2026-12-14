import { describe, it, expect, vi } from 'vitest';
import { saveClone } from '@shiro/commands/git';
import { FileSystem } from '@shiro/filesystem';

async function setup(name: string) {
  const fs = new FileSystem();
  await fs.init();
  const dir = '/home/user/' + name;
  await fs.mkdir(dir + '/.git', { recursive: true });
  await fs.writeFile(dir + '/readme', 'checkout');
  return { fs, dir };
}

describe('saving a clone (#167)', () => {
  it('reports success only when another filesystem can see the checkout', async () => {
    const { fs, dir } = await setup('persist');
    expect(await saveClone(fs, dir, false)).toBeNull();
    const next = new FileSystem();
    await next.init();
    expect(await next.readFile(dir + '/readme', 'utf8')).toBe('checkout');
  });

  it('discards the incomplete new clone when even small writes are refused', async () => {
    const { fs, dir } = await setup('stalled');
    vi.spyOn(fs, 'sync').mockImplementationOnce(() => new Promise<void>(() => {}));
    vi.spyOn(fs, 'storageStalled', 'get').mockReturnValue(true);
    expect(await saveClone(fs, dir, false)).toContain('Removed the incomplete clone');
    expect(await fs.exists(dir)).toBe(false);
    await fs.writeFile('/home/user/after', 'still works');
    await fs.sync();
    expect(await fs.readFile('/home/user/after', 'utf8')).toBe('still works');
  });

  it('preserves pre-existing destinations and concurrent edits', async () => {
    for (const existed of [true, false]) {
      const { fs, dir } = await setup('kept-' + existed);
      vi.spyOn(fs, 'sync').mockImplementationOnce(async () => {
        if (!existed) await fs.writeFile(dir + '/readme', 'edited');
        throw Object.assign(new Error('full'), { code: 'ENOSPC' });
      });
      expect(await saveClone(fs, dir, existed)).toContain('Files may be unsaved');
      expect(await fs.readFile(dir + '/readme', 'utf8')).toBe(existed ? 'checkout' : 'edited');
    }
  });
});
