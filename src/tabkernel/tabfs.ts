/**
 * tabcomputer's files in the Linux guest (tabkernel, docs/TABKERNEL.md): an
 * unkernel `Fs` (served to the guest over 9p) on tabcomputer's FileSystem,
 * so one folder is the same files at the same path on both sides. Claude
 * Code on the page and the commands it runs in Linux then see one project.
 *
 * tabcomputer's files are whole-file (IndexedDB), the guest's are random
 * access: an open file is read whole on first use, its writes change that
 * copy, and the copy is written back soon after (WRITE_BACK_MS), on fsync,
 * on close, before its path is renamed or removed, and when `flushTabFs()`
 * asks (the Bash bridge does, before a command's status goes back to
 * Claude Code, so what the command wrote is there when Claude reads it).
 */
import type { Fs, FsAttr, FsDirEntry, FsFile, FsOpenFlags, FsSetAttr } from 'unkernel/web';
import type { FileSystem, StatResult } from '../filesystem';

const WRITE_BACK_MS = 40;

interface Handle {
  path: string;
  data: Uint8Array | null;
  size: number;
  dirty: boolean;
  gone: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  writing: Promise<void> | null;
}

const errno = (code: string, message = code) => Object.assign(new Error(message), { code });

/** The guest's file mode bits of a tabcomputer stat */
function attrOf(st: StatResult, ino?: number): FsAttr {
  const type = st.type;
  const perm = (st.mode ?? (type === 'dir' ? 0o755 : 0o644)) & 0o7777;
  const mtimeMs = st.mtime.getTime();
  return {
    type,
    mode: type === 'symlink' ? 0o777 : perm,
    size: type === 'dir' ? 4096 : st.size,
    mtimeMs,
    ctimeMs: st.ctime.getTime(),
    atimeMs: st.atimeMs ?? mtimeMs,
    nlink: type === 'dir' ? 2 : 1,
    ...(ino ? { ino } : {}),
  };
}

export interface TabFs extends Fs {
  /** Write back every open file's changes now */
  flush(): Promise<void>;
}

const all = new Set<TabFs>();
/** Write back what the guest wrote to every shared folder (the Bash bridge, before it answers) */
export async function flushTabFs(): Promise<void> {
  await Promise.all([...all].map((f) => f.flush()));
}

/** tabcomputer's folder `root` as an unkernel Fs (mount it at the same path in the guest) */
export function tabFs(fs: FileSystem, root: string): TabFs {
  const base = root.replace(/\/+$/, '');
  const tp = (p: string) => (p === '/' ? base || '/' : base + p);
  const open = new Map<string, Set<Handle>>();
  const ino = (path: string) => { try { return fs.inoOf(path); } catch { return undefined; } };

  const track = (h: Handle) => { let s = open.get(h.path); if (!s) open.set(h.path, s = new Set()); s.add(h); };
  const untrack = (h: Handle) => { const s = open.get(h.path); s?.delete(h); if (s && !s.size) open.delete(h.path); };

  async function load(h: Handle): Promise<Uint8Array> {
    if (h.data) return h.data;
    const raw = await fs.readFile(h.path);
    h.data = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw;
    h.size = h.data.length;
    return h.data;
  }
  function writeBack(h: Handle): Promise<void> {
    if (h.timer) { clearTimeout(h.timer); h.timer = null; }
    if (!h.dirty || h.gone || !h.data) return h.writing ?? Promise.resolve();
    h.dirty = false;
    const bytes = h.data.slice(0, h.size);
    const prev = h.writing ?? Promise.resolve();
    const p = prev.then(() => fs.writeFile(h.path, bytes)).catch((e) => { console.warn('[tabkernel] write-back failed', h.path, e); });
    h.writing = p.finally(() => { if (h.writing === p) h.writing = null; });
    return p;
  }
  const soon = (h: Handle) => { if (!h.timer) h.timer = setTimeout(() => writeBack(h), WRITE_BACK_MS); };
  /** Flush the open copies of `path` (and below it) before it moves or goes */
  async function settle(path: string): Promise<void> {
    const work: Promise<void>[] = [];
    for (const [p, hs] of open) if (p === path || p.startsWith(path + '/')) for (const h of hs) work.push(writeBack(h));
    await Promise.all(work);
  }

  function handle(path: string, flags: FsOpenFlags, fresh: boolean, size: number): FsFile {
    const h: Handle = { path, data: fresh ? new Uint8Array(0) : null, size: fresh ? 0 : size, dirty: false, gone: false, timer: null, writing: null };
    track(h);
    if (flags.truncate && !fresh) { h.data = new Uint8Array(0); h.size = 0; h.dirty = true; soon(h); }
    const file: FsFile = {
      async read(offset, length) {
        const d = await load(h);
        return d.slice(Math.min(offset, h.size), Math.min(offset + length, h.size));
      },
      async getattr() {
        const st = await fs.stat(h.path).catch(() => null);
        if (!st) {
          if (h.gone || h.data) return { type: 'file', mode: 0o644, size: h.size, mtimeMs: Date.now(), ctimeMs: Date.now() };
          throw errno('ENOENT');
        }
        return { ...attrOf(st, ino(h.path)), size: h.data ? h.size : st.size };
      },
      async setattr(attr) {
        if (attr.size !== undefined) { await resize(attr.size); }
        if (attr.mode !== undefined) await fs.chmod(h.path, attr.mode & 0o7777);
      },
      async fsync() { await writeBack(h); },
      async close() { await writeBack(h); untrack(h); },
    };
    async function resize(n: number) {
      const d = await load(h);
      if (n > d.length) { const g = new Uint8Array(Math.max(n, d.length * 2)); g.set(d.subarray(0, h.size)); h.data = g; }
      else if (n > h.size) h.data!.fill(0, h.size, n);
      h.size = n; h.dirty = true; soon(h);
    }
    if (flags.write || flags.append) {
      file.write = async (offset, data) => {
        let d = await load(h);
        const at = flags.append ? h.size : offset;
        const end = at + data.length;
        if (end > d.length) { const g = new Uint8Array(Math.max(end, Math.ceil(d.length * 1.5))); g.set(d.subarray(0, h.size)); d = h.data = g; }
        if (at > h.size) d.fill(0, h.size, at);
        d.set(data, at);
        if (end > h.size) h.size = end;
        h.dirty = true; soon(h);
        return data.length;
      };
    }
    return file;
  }

  const self: TabFs = {
    async getattr(p) {
      const path = tp(p);
      const st = await fs.lstat(path);
      const a = attrOf(st, ino(path));
      // An open copy not yet written back is the file's size now
      const hs = open.get(path);
      if (hs && st.type === 'file') for (const h of hs) if (h.data && (h.dirty || h.timer)) { a.size = h.size; a.mtimeMs = Date.now(); }
      return a;
    },
    async readdir(p): Promise<FsDirEntry[]> {
      const dir = tp(p);
      const names = await fs.readdir(dir);
      const out = await Promise.all(names.map(async (name) => {
        const path = dir === '/' ? `/${name}` : `${dir}/${name}`;
        const st = await fs.lstat(path).catch(() => null);
        return st ? { name, type: st.type, ...(ino(path) ? { ino: ino(path)! } : {}) } as FsDirEntry : null;
      }));
      return out.filter((e): e is FsDirEntry => !!e);
    },
    async open(p, flags) {
      const path = tp(p);
      const st = await fs.stat(path);
      if (st.type === 'dir') throw errno('EISDIR');
      return handle(path, flags, false, st.size);
    },
    async create(p, mode) {
      const path = tp(p);
      await fs.writeFile(path, new Uint8Array(0), { mode: mode & 0o7777 });
      return handle(path, { read: true, write: true, truncate: false, append: false }, true, 0);
    },
    async mkdir(p, mode) {
      const path = tp(p);
      if (await fs.exists(path)) throw errno('EEXIST');
      await fs.mkdir(path);
      await fs.chmod(path, mode & 0o7777).catch(() => {});
    },
    async symlink(p, target) { await fs.symlink(target, tp(p)); },
    async readlink(p) { return fs.readlink(tp(p)); },
    async remove(p, dir) {
      const path = tp(p);
      for (const [q, hs] of open) if (q === path) for (const h of hs) { if (h.timer) clearTimeout(h.timer); h.timer = null; h.gone = true; }
      if (dir) await fs.rmdir(path); else await fs.unlink(path);
    },
    async rename(from, to) {
      const a = tp(from), b = tp(to);
      await settle(a);
      await settle(b);
      for (const h of open.get(b) ?? []) h.gone = true;
      await fs.rename(a, b);
      // Open copies follow their file
      for (const [q, hs] of [...open]) {
        if (q !== a && !q.startsWith(a + '/')) continue;
        for (const h of [...hs]) { untrack(h); h.path = b + q.slice(a.length); track(h); }
      }
    },
    async link(target, p) { await settle(tp(target)); await fs.link(tp(target), tp(p)); },
    async setattr(p, attr: FsSetAttr) {
      const path = tp(p);
      if (attr.size !== undefined) {
        await settle(path);
        const raw = await fs.readFile(path);
        const d = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw;
        const out = new Uint8Array(attr.size);
        out.set(d.subarray(0, Math.min(d.length, attr.size)));
        await fs.writeFile(path, out);
        for (const h of open.get(path) ?? []) { h.data = null; }
      }
      if (attr.mode !== undefined) await fs.chmod(path, attr.mode & 0o7777);
      if (attr.mtimeMs !== undefined || attr.atimeMs !== undefined) {
        const st = await fs.stat(path).catch(() => null);
        const m = attr.mtimeMs ?? st?.mtime.getTime() ?? Date.now();
        await fs.utimes(path, attr.atimeMs ?? m, m);
      }
    },
    statfs() { return { bsize: 4096, blocks: 1 << 22, bfree: 1 << 21, files: 1 << 20, ffree: 1 << 19 }; },
    async flush() {
      const work: Promise<void>[] = [];
      for (const hs of open.values()) for (const h of hs) work.push(writeBack(h));
      await Promise.all(work);
    },
  };
  all.add(self);
  return self;
}
