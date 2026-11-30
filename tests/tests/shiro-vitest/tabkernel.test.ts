/**
 * tabkernel (docs/TABKERNEL.md): the server's /wisp (the TCP relay's policy
 * for unkernel's Wisp client) and /unkernel/ routes, the shared home's
 * adapter (src/tabkernel/tabfs.ts) on tabcomputer's FileSystem, and the
 * guest's environment and size. The browser check is tests/browser/tabkernel.mjs.
 */
import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { createTestShell } from './helpers';
import { tabFs, flushTabFs } from '@shiro/tabkernel/tabfs';
import { guestEnv, BASH_BRIDGE, installBridge } from '@shiro/tabkernel/bridge';
import { guestCpus, guestMemoryMiB } from '@shiro/tabkernel/vm';

const serverPath = decodeURIComponent(new URL('../../../server.mjs', import.meta.url).pathname);
const unkernelNode = decodeURIComponent(new URL('../../../node_modules/unkernel/dist/node.mjs', import.meta.url).pathname);

/** server.mjs's relay with /wisp behind an http server, driven by unkernel's own Wisp client, in a child process */
function runWisp(): Promise<Record<string, unknown>> {
  const script = `
import { createServer } from 'node:http';
import net from 'node:net';
const { createTcpRelay, unkernelRequest } = await import(${JSON.stringify(serverPath)});
const { wispBackend } = await import(${JSON.stringify(unkernelNode)});
const ORIGIN = 'http://app.test';
const echo = net.createServer((s) => s.pipe(s));
await new Promise((r) => echo.listen(0, '127.0.0.1', r));
const port = echo.address().port;
const logs = [];
const relay = createTcpRelay({ enabled: true, allowedOrigins: [ORIGIN], ports: [port], allowCidrs: ['127.0.0.1/32'], secret: 'test' }, { log: (m) => logs.push(m) });
const server = createServer((req, res) => relay.handleToken(req, res));
server.on('upgrade', (req, socket, head) => relay.handleWispUpgrade(req, socket, head));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
const token = async (use) => (await (await fetch(base + '/tcp/token' + (use ? '?use=' + use : ''), { method: 'POST', headers: { origin: ORIGIN } })).json());
const out = {};
const tw = await token('wisp'), tt = await token();
out.wispTtlH = Math.round((tw.expires - Date.now()) / 36e5);
out.tcpTtlMin = Math.round((tt.expires - Date.now()) / 6e4);
const upgrade = (url, origin) => new Promise((r) => { const ws = new WebSocket(url, { headers: origin ? { Origin: origin } : {} }); ws.onopen = () => { ws.close(); r('open'); }; ws.onerror = () => r('refused'); });
out.noOrigin = await upgrade(base.replace('http', 'ws') + '/wisp?t=' + tw.token, null);
out.badToken = await upgrade(base.replace('http', 'ws') + '/wisp?t=1.x', ORIGIN);
const be = wispBackend(base.replace('http', 'ws') + '/wisp?t=' + tw.token, { headers: { Origin: ORIGIN } });
const talk = (host, p, send) => new Promise((resolve) => {
  let got = '';
  const c = be.connect({ host, port: p }, { onConnect() {}, onEnd() {}, onDrain() {}, onData: (b) => { got += Buffer.from(b).toString(); if (got === send) { c.close?.(); resolve({ got }); } }, onClose: (e) => resolve({ got, err: e ? String(e.message || e) : null }) });
  c.write(new TextEncoder().encode(send));
  setTimeout(() => resolve({ got, err: 'timeout' }), 5000);
});
out.echo = await talk('127.0.0.1', port, 'ping-wisp');
{ const b = await talk('127.0.0.1', port, 'x'.repeat(300000)); out.big = b.got.length; out.bigErr = b.err; }
out.badPort = await talk('127.0.0.1', port + 1, 'no');
out.blocked = await talk('10.0.0.1', port, 'no');
out.routes = ['v0.3.0-261130-3ef745b/debian.erofs', 'v0.3.0-261130-3ef745b/distros.json', 'v0.3.0-261130-3ef745b/../x', 'main/debian.erofs', 'v0.3.0-261130-3ef745b/a/b.erofs'].map((r) => unkernelRequest(r));
out.logs = logs.filter((l) => l.startsWith('[wisp]'));
be.close(); echo.close(); server.close(); relay.close();
console.log(JSON.stringify(out));
process.exit(0);
`;
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = '';
    p.stdout!.on('data', (d) => { buf += d; });
    p.once('exit', (code) => {
      const line = buf.split('\n').reverse().find((l) => l.startsWith('{'));
      if (!line) return reject(new Error(`wisp harness exited ${code}: ${buf}`));
      resolve(JSON.parse(line));
    });
  });
}

describe('server.mjs /wisp: the TCP relay for unkernel', () => {
  it('needs an allowed Origin and a token; carries a stream; keeps the relay policy', async () => {
    const r = await runWisp() as any;
    expect(r.wispTtlH).toBe(24);
    expect(r.tcpTtlMin).toBe(10);
    expect(r.noOrigin).toBe('refused');
    expect(r.badToken).toBe('refused');
    expect(r.echo).toEqual({ got: 'ping-wisp' });
    expect([r.big, r.bigErr]).toEqual([300000, undefined]);
    expect(r.badPort.got).toBe('');
    expect(r.badPort.err).toMatch(/blocked/);
    expect(r.blocked.got).toBe('');
    expect(r.blocked.err).toMatch(/blocked/);
    expect(r.logs.some((l: string) => /refused 127\.0\.0\.1:\d+: port not allowed/.test(l))).toBe(true);
    expect(r.logs.some((l: string) => /refused 10\.0\.0\.1:\d+: blocked address/.test(l))).toBe(true);
    expect(r.routes).toEqual([
      { tag: 'v0.3.0-261130-3ef745b', kind: 'image', file: 'debian.erofs' },
      { tag: 'v0.3.0-261130-3ef745b', kind: 'list' },
      null, null, null,
    ]);
  }, 30_000);
});

describe('the shared home (tabfs.ts)', () => {
  it('is tabcomputer\'s files, read and written as the guest does', async () => {
    const { fs } = await createTestShell();
    await fs.mkdir('/home/user/proj', { recursive: true });
    await fs.writeFile('/home/user/proj/a.txt', 'hello world');
    const t = tabFs(fs, '/home/user');
    expect((await t.getattr('/proj')).type).toBe('dir');
    const a = await t.getattr('/proj/a.txt');
    expect(a.type).toBe('file');
    expect(a.size).toBe(11);
    expect((await t.readdir('/proj')).map((e) => [e.name, e.type])).toEqual([['a.txt', 'file']]);
    // random-access writes, read back, written back on close
    const f = await t.open('/proj/a.txt', { read: true, write: true, truncate: false, append: false });
    expect(new TextDecoder().decode(await f.read(6, 5))).toBe('world');
    await f.write!(6, new TextEncoder().encode('there'));
    await f.write!(20, new TextEncoder().encode('!'));
    expect((await t.getattr('/proj/a.txt')).size).toBe(21);
    await f.close!();
    const back = await fs.readFile('/home/user/proj/a.txt');
    expect(Array.from(back as Uint8Array)).toEqual([...new TextEncoder().encode('hello there'), 0, 0, 0, 0, 0, 0, 0, 0, 0, ...new TextEncoder().encode('!')]);
    // create, rename while open with unwritten changes: the changes follow the file
    const g = await t.create!('/proj/tmp.lock', 0o644);
    await g.write!(0, new TextEncoder().encode('locked'));
    await t.rename!('/proj/tmp.lock', '/proj/final');
    expect(await fs.readFile('/home/user/proj/final', 'utf8')).toBe('locked');
    await g.write!(6, new TextEncoder().encode('+'));
    await flushTabFs();
    expect(await fs.readFile('/home/user/proj/final', 'utf8')).toBe('locked+');
    expect(await fs.exists('/home/user/proj/tmp.lock')).toBe(false);
    // truncation, mode, symlinks, mkdir, removal
    const h = await t.open('/proj/final', { read: true, write: true, truncate: true, append: false });
    await h.write!(0, new TextEncoder().encode('new'));
    await h.close!();
    expect(await fs.readFile('/home/user/proj/final', 'utf8')).toBe('new');
    await t.setattr!('/proj/final', { mode: 0o755 });
    expect((await t.getattr('/proj/final')).mode).toBe(0o755);
    await t.setattr!('/proj/final', { size: 1 });
    expect(await fs.readFile('/home/user/proj/final', 'utf8')).toBe('n');
    await t.symlink!('/proj/link', 'final');
    expect(await t.readlink!('/proj/link')).toBe('final');
    expect((await t.getattr('/proj/link')).type).toBe('symlink');
    await t.mkdir!('/proj/sub', 0o755);
    await expect(t.mkdir!('/proj/sub', 0o755)).rejects.toMatchObject({ code: 'EEXIST' });
    await t.remove!('/proj/sub', true);
    await t.remove!('/proj/link', false);
    expect(await fs.exists('/home/user/proj/sub')).toBe(false);
    await expect(t.getattr('/proj/nope')).rejects.toMatchObject({ code: 'ENOENT' });
    // a removed file's open copy is never written back
    const k = await t.open('/proj/final', { read: true, write: true, truncate: false, append: false });
    await k.write!(0, new TextEncoder().encode('zzz'));
    await t.remove!('/proj/final', false);
    await k.close!();
    expect(await fs.exists('/home/user/proj/final')).toBe(false);
  });

  it("installs Claude Code's Bash bridge as a builtin's file", async () => {
    const { fs } = await createTestShell();
    await installBridge(fs);
    const text = await fs.readFile(BASH_BRIDGE, 'utf8');
    expect(text).toMatch(/^#!\/usr\/libexec\/tabcomputer\/builtin\n/);
    expect(BASH_BRIDGE.split('/').pop()).toBe('tabkernel-bash');
    expect(BASH_BRIDGE).toContain('bash'); // Claude Code takes only a path with bash or zsh in it
  });
});

describe('the guest', () => {
  it("gets the caller's environment without the page's own variables", () => {
    const env = guestEnv({ PATH: '/x', HOME: '/root', TERM: 'xterm-256color', CLAUDECODE: '1', TABCOMPUTER_FOO: '1', NODE_OPTIONS: '--x', LANG: 'C.UTF-8' });
    expect(env).toEqual({ TERM: 'xterm-256color', CLAUDECODE: '1', LANG: 'C.UTF-8', PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', HOME: '/home/user', USER: 'user', LOGNAME: 'user', SHELL: '/bin/bash' });
  });
  it('is sized for the host', () => {
    expect(guestCpus(8, true)).toBe(4);
    expect(guestCpus(4, true)).toBe(3);
    expect(guestCpus(1, true)).toBe(1);
    expect(guestCpus(8, false)).toBe(1);
    expect(guestMemoryMiB(8)).toBe(1024);
    expect(guestMemoryMiB(4)).toBe(512);
    expect(guestMemoryMiB(undefined)).toBe(1024);
  });
});
