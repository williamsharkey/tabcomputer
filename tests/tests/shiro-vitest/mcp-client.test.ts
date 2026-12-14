import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestShell, run } from './helpers';
import { mcpCmd } from '@shiro/commands/mcp-client';

const result = (text: string, isError = false) => ({ isError, content: [{ type: 'text', text }] });
const fake = async (call: (id: number) => Response) => {
  const { shell } = await createTestShell();
  shell.commands.register(mcpCmd);
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const { id, method } = JSON.parse(String(init.body));
    if (method === 'tools/call') return call(id);
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    return Response.json({ id, result: method === 'tools/list' ? { tools: [{ name: 'validate' }] } : {} });
  });
  expect((await run(shell, 'mcp connect https://example.invalid/mcp')).exitCode).toBe(0);
  return shell;
};
const sse = (data: string, cancel: () => void, close = false) => {
  const bytes = new TextEncoder().encode(data);
  const body = new ReadableStream({
    start(c) {
      if (bytes.length < 10000) {
        for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
      } else c.enqueue(bytes);
      if (close) c.close();
    },
    cancel,
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
};
afterEach(() => {
  window.__shiroMCPConnections?.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('mcp call', () => {
  it('preserves the tool result with --json and stops && on tool errors', async () => {
    let denied = false;
    const shell = await fake(id => Response.json({ id, result: denied ? result('denied', true) : result('ok') }));
    const ok = await run(shell, 'mcp call validate');
    expect(ok.exitCode).toBe(0);
    expect(ok.output.trim()).toBe('ok');
    denied = true;
    const r = await run(shell, 'mcp call validate && echo should-not-run');
    expect(r.exitCode).toBe(2);
    expect(r.output).toContain('denied');
    expect(r.output).not.toContain('should-not-run');
    let out = '', err = '';
    const code = await shell.execute('mcp call --json validate', x => out += x, x => err += x);
    expect(code).toBe(2);
    expect(JSON.parse(out)).toEqual(result('denied', true));
    expect(err).toContain('denied');
  });

  it('stops on its own reply on an open stream, across CRLF and UTF-8 splits', async () => {
    const cancel = vi.fn();
    const shell = await fake(id => sse([
      ': keepalive', 'data: {"method":"notifications/progress"}',
      'data: ' + JSON.stringify({ id: id + 3, result: result('other') }),
      'data: ' + JSON.stringify({ id: id - 1, error: { code: -1, message: 'unrelated' } }),
      'data: {"id":' + id + ',\r\ndata: "result":' + JSON.stringify(result('mine 🎵')) + '}',
      '',
    ].join('\r\n\r\n'), cancel));
    const r = await run(shell, 'mcp call validate');
    expect(r.output.trim()).toBe('mine 🎵');
    expect(r.exitCode).toBe(0);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('returns immediately on the matching RPC error', async () => {
    const cancel = vi.fn();
    const shell = await fake(id => sse('data: ' + JSON.stringify({ id, error: { code: -1, message: 'failed' } }) + '\n\n', cancel));
    const r = await run(shell, 'mcp call validate');
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain('MCP error -1: failed');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('limits a never-ending event and rejects unmatched JSON and ended streams', async () => {
    for (const response of [Response.json({ id: 0, result: result('other') }), sse('data: {}\n\n', () => {}, true),
      sse('data: ' + 'x'.repeat(8 * 1024 * 1024), () => {})]) {
      const shell = await fake(() => response);
      expect((await run(shell, 'mcp call validate')).exitCode).toBe(1);
    }
  });

  it('keeps the deadline after headers and releases an unmatched open reader', async () => {
    const cancel = vi.fn();
    const stream = sse('data: {"id":0,"result":{}}\n\n', cancel);
    const shell = await fake(() => stream);
    vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout'] });
    const ctx = { shell, args: ['call', 'validate'], stdout: '', stderr: '' };
    const promise = mcpCmd.exec(ctx as any);
    await vi.advanceTimersByTimeAsync(30001);
    expect(await promise).toBe(1);
    expect(ctx.stderr).toContain('timed out');
    expect(cancel).toHaveBeenCalledOnce();
    expect(stream.body!.locked).toBe(false);
  });
});
