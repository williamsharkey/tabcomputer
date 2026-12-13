/**
 * The built-in curl's options and output, as a real curl has them: long options
 * (--header, --data, --request), -w, -v, the status line, exit statuses, an
 * error for an unknown option, and binary bodies through a pipe.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createTestShell, run as runRaw } from './helpers';
import { formatWriteOut } from '@shiro/commands/fetch';

/** run(), with the terminal's \r\n as \n */
async function run(shell: Parameters<typeof runRaw>[0], cmd: string) {
  const r = await runRaw(shell, cmd);
  return { ...r, output: r.output.replace(/\r\n/g, '\n') };
}

interface Seen { url: string; method: string; headers: Record<string, string>; body: string }

function stubFetch(make: () => Response = () => new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } })) {
  const seen: Seen[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    seen.push({ url, method: init.method || 'GET', headers: { ...(init.headers as Record<string, string>) }, body: String(init.body ?? '') });
    return make();
  });
  return seen;
}

describe('curl options', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('long options send the method, header and data they name', async () => {
    const seen = stubFetch();
    const { shell } = await createTestShell();
    const r = await run(shell, "curl -s --request PUT --header 'X-A: 1' --data 'a=1' --data b=2 https://example.com/x");
    expect(r.exitCode).toBe(0);
    expect(seen[0]).toMatchObject({ url: 'https://example.com/x', method: 'PUT', body: 'a=1&b=2' });
    expect(seen[0].headers['X-A']).toBe('1');
    expect(seen[0].headers['Content-Type']).toBe('application/x-www-form-urlencoded');
  });

  it('-d makes a POST; --opt=value and attached short values work', async () => {
    const seen = stubFetch();
    const { shell } = await createTestShell();
    await run(shell, "curl -s -dk=v https://example.com/a");
    await run(shell, "curl -s -XDELETE --user-agent=t/1 https://example.com/b");
    expect(seen[0]).toMatchObject({ method: 'POST', body: 'k=v' });
    expect(seen[1].method).toBe('DELETE');
    expect(seen[1].headers['User-Agent']).toBe('t/1');
  });

  it('--json sets the JSON headers; -G puts data in the query', async () => {
    const seen = stubFetch();
    const { shell } = await createTestShell();
    await run(shell, `curl -s --json '{"a":1}' https://example.com/j`);
    await run(shell, "curl -s -G --data-urlencode 'q=a b' https://example.com/s");
    expect(seen[0]).toMatchObject({ method: 'POST', body: '{"a":1}' });
    expect(seen[0].headers['Content-Type']).toBe('application/json');
    expect(seen[1]).toMatchObject({ method: 'GET', url: 'https://example.com/s?q=a%20b' });
  });

  it('-I sends HEAD and prints a status line with the version and reason', async () => {
    const seen = stubFetch(() => new Response(null, { status: 200, headers: { 'content-type': 'text/html' } }));
    const { shell } = await createTestShell();
    const r = await run(shell, 'curl -sI https://example.com/');
    expect(seen[0].method).toBe('HEAD');
    expect(r.output.split('\n')[0]).toBe('HTTP/1.1 200 OK');
    expect(r.output).toContain('content-type: text/html');
  });

  it('-w prints the status code, after the body or alone with -o', async () => {
    stubFetch(() => new Response('nope', { status: 404 }));
    const { shell } = await createTestShell();
    const r = await run(shell, "curl -s -o /dev/null -w '%{http_code}\\n' https://example.com/missing");
    expect(r.output).toBe('404\n');
    expect(r.exitCode).toBe(0);
    const r2 = await run(shell, "curl -s -w ' %{http_code}' https://example.com/missing");
    expect(r2.output).toBe('nope 404');
  });

  it('an HTTP error exits 0 without -f, 22 with it, and -f without -s says why', async () => {
    stubFetch(() => new Response('gone', { status: 500 }));
    const { shell } = await createTestShell();
    expect((await run(shell, 'curl -s https://example.com/e > /dev/null')).exitCode).toBe(0);
    expect((await run(shell, 'curl -sf https://example.com/e')).exitCode).toBe(22);
    const r = await run(shell, 'curl -f https://example.com/e');
    expect(r.exitCode).toBe(22);
    expect(r.output).toContain('The requested URL returned error: 500');
  });

  it('-v writes the request and response headers to stderr', async () => {
    stubFetch();
    const { shell } = await createTestShell();
    const r = await run(shell, "curl -sv -H 'X-B: 2' https://example.com/p?q=1 2>&1 >/dev/null");
    expect(r.output).toContain('> GET /p?q=1 HTTP/1.1');
    expect(r.output).toContain('> Host: example.com');
    expect(r.output).toContain('> X-B: 2');
    expect(r.output).toContain('< HTTP/1.1 200 OK');
  });

  it('an unknown option is an error, not ignored', async () => {
    const seen = stubFetch();
    const { shell } = await createTestShell();
    const r = await run(shell, 'curl --frobnicate https://example.com/');
    expect(r.exitCode).toBe(2);
    expect(r.output).toContain('curl: option --frobnicate: is unknown');
    expect(seen.length).toBe(0);
    // options that don't apply to a fetch from the page are accepted
    expect((await run(shell, 'curl -sk --compressed --retry 3 --connect-timeout 5 https://example.com/ > /dev/null')).exitCode).toBe(0);
  });

  it('a binary body piped on arrives byte for byte, with nothing added', async () => {
    const bytes = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x80, 0xff, 0x00, 0xc3, 0x28]);
    stubFetch(() => new Response(bytes, { status: 200 }));
    const { fs, shell } = await createTestShell();
    expect((await run(shell, 'curl -s https://example.com/b | wc -c')).output.trim()).toBe(String(bytes.length));
    await run(shell, 'curl -s https://example.com/b > /tmp/b.bin');
    expect(Array.from(await fs.readFile('/tmp/b.bin') as Uint8Array)).toEqual(Array.from(bytes));
  });
});

describe('formatWriteOut', () => {
  it('fills variables and escapes', () => {
    const v = { status: 201, method: 'POST', url: 'https://e.x/', contentType: 'a/b', size: 12, seconds: 0.5, headerSize: 30 };
    expect(formatWriteOut('%{http_code}\\t%{size_download} %{content_type} 100%%\\n', v)).toBe('201\t12 a/b 100%\n');
    expect(formatWriteOut('%{nonsense}x', v)).toBe('x');
  });
});

describe('curl --help', () => {
  it('prints usage and exits 0', async () => {
    const { shell } = await createTestShell();
    const r = await run(shell, 'curl --help');
    expect(r.exitCode).toBe(0);
    expect(r.output).toContain('Usage: curl');
  });
});
