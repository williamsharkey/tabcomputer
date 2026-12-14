/**
 * MCP Streamable HTTP client — connects tabcomputer to external MCP servers.
 * Uses fetch() POST with JSON-RPC 2.0 to any MCP server endpoint.
 *
 * Subcommands:
 *   mcp connect <url>        — Initialize session, list tools
 *   mcp disconnect [url]     — Close session
 *   mcp tools [url]          — List tools on a connection
 *   mcp call [--json] <tool> [args]   — Call a tool, print result
 *   mcp status               — Show all active connections
 */

import { Command, CommandContext } from './index';

interface MCPConnection {
  url: string;
  sessionId: string | null;
  tools: MCPTool[];
  connectedAt: number;
}

interface MCPTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

declare global {
  interface Window {
    __shiroMCPConnections?: Map<string, MCPConnection>;
  }
}

function getConnections(): Map<string, MCPConnection> {
  if (!window.__shiroMCPConnections) {
    window.__shiroMCPConnections = new Map();
  }
  return window.__shiroMCPConnections;
}

let nextId = 1;

async function jsonRpcRequest(
  url: string,
  method: string,
  params?: Record<string, unknown>,
  sessionId?: string | null,
): Promise<{ result: unknown; sessionId: string | null }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
  };
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }

  const id = nextId++;
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id,
    method,
    ...(params !== undefined ? { params } : {}),
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const resp = await fetch(url, { method: 'POST', headers, body, signal: controller.signal });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status}: ${text.slice(0, 200)}`);
    }
    const eventStream = /^text\/event-stream\b/i.test(resp.headers.get('content-type') || '');
    const message = eventStream ? await eventReply(resp, id, controller.signal) : await resp.json();
    if (!isReply(message, id)) throw new Error(`No matching response for request ${id}`);
    if (message.error) throw new Error(`MCP error ${message.error.code}: ${message.error.message}`);
    return { result: message.result, sessionId: resp.headers.get('Mcp-Session-Id') || sessionId || null };
  } catch (err) {
    if (controller.signal.aborted) throw new Error('Request timed out (30s)');
    throw err;
  } finally { clearTimeout(timeout); }
}

type Reply = { result?: unknown; error?: { code: number; message: string } };
function isReply(value: any, id: number): value is Reply {
  return value?.id === id && ('result' in value || !!value.error);
}

// A stream can stay open for notifications after our response. Keep only
// the current event, decode across byte boundaries and release the reader
// as soon as the matching result or error arrives.
async function eventReply(resp: Response, id: number, signal: AbortSignal): Promise<Reply> {
  const reader = resp.body?.getReader();
  if (!reader) throw new Error('Missing MCP response body');
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder();
  const limit = 8 * 1024 * 1024;
  let line = '', data = '', cr = false;
  function consume(): Reply | undefined {
    const current = line;
    line = '';
    if (current) {
      if (current === 'data' || current.startsWith('data:')) data += current.slice(5).replace(/^ /, '') + '\n';
      return;
    }
    if (!data) return;
    const event = data;
    data = '';
    try {
      const json = JSON.parse(event);
      if (isReply(json, id)) return json;
    } catch { /* non-JSON keepalive */ }
  }
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      const chunk = decoder.decode(value, { stream: !done });
      let start = cr && chunk.startsWith('\n') ? 1 : 0;
      if (chunk.length) cr = chunk.endsWith('\r');
      for (let i = start; i <= chunk.length; i++) {
        if (i < chunk.length && chunk[i] !== '\r' && chunk[i] !== '\n') continue;
        if (line.length + data.length + i - start > limit) throw new Error('MCP event exceeds 8 MiB');
        line += chunk.slice(start, i);
        if (i === chunk.length) break;
        const reply = consume();
        if (reply) return reply;
        if (chunk[i] === '\r' && chunk[i + 1] === '\n') i++;
        start = i + 1;
      }
      if (done) {
        const last = consume() ?? consume();
        if (last) return last;
        throw new Error(`No matching response for request ${id}`);
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

async function mcpConnect(url: string): Promise<{ conn: MCPConnection; output: string }> {
  const conns = getConnections();

  // Initialize handshake
  const initResp = await jsonRpcRequest(url, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'shiro', version: '1.0.0' },
  });

  const sessionId = initResp.sessionId;

  // Send initialized notification (no id field = notification)
  const notifHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sessionId) notifHeaders['Mcp-Session-Id'] = sessionId;
  await fetch(url, {
    method: 'POST',
    headers: notifHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });

  // List tools
  const toolsResp = await jsonRpcRequest(url, 'tools/list', {}, sessionId);
  const toolsList = (toolsResp.result as Record<string, unknown>)?.tools;
  const tools: MCPTool[] = Array.isArray(toolsList) ? toolsList as MCPTool[] : [];

  const conn: MCPConnection = { url, sessionId, tools, connectedAt: Date.now() };
  conns.set(url, conn);

  let out = `Connected to ${url}\n`;
  if (sessionId) out += `Session: ${sessionId}\n`;
  out += `${tools.length} tool(s) available:\n`;
  for (const t of tools) {
    out += `  ${t.name}`;
    if (t.description) out += ` — ${t.description}`;
    out += '\n';
  }
  return { conn, output: out };
}

async function mcpDisconnect(url: string): Promise<string> {
  const conns = getConnections();
  const conn = conns.get(url);
  if (!conn) return `Not connected to ${url}\n`;

  // Send DELETE to close session
  try {
    const headers: Record<string, string> = {};
    if (conn.sessionId) headers['Mcp-Session-Id'] = conn.sessionId;
    await fetch(url, { method: 'DELETE', headers });
  } catch { /* ignore close errors */ }

  conns.delete(url);
  return `Disconnected from ${url}\n`;
}

function findConnectionForTool(toolName: string): MCPConnection | null {
  const conns = getConnections();
  for (const conn of conns.values()) {
    if (conn.tools.some(t => t.name === toolName)) return conn;
  }
  return null;
}

export const mcpCmd: Command = {
  name: 'mcp',
  description: 'MCP Streamable HTTP client — connect to external MCP servers',

  async exec(ctx: CommandContext): Promise<number> {
    const sub = ctx.args[0];

    if (!sub || sub === 'help' || sub === '--help') {
      ctx.stdout =
        'Usage: mcp <subcommand>\n' +
        '\n' +
        'Subcommands:\n' +
        '  connect <url>        Connect to an MCP server\n' +
        '  disconnect [url]     Disconnect from a server\n' +
        '  tools [url]          List tools (all or for a specific server)\n' +
        '  call [--json] <tool> [args]   Call a tool (status 2 for tool errors, 1 for request failures)\n' +
        '  status               Show all active connections\n' +
        '\n' +
        'Note: Only works with CORS-enabled MCP servers (e.g. *.shiro.computer).\n' +
        'Localhost servers won\'t work from browser due to CORS restrictions.\n';
      return 0;
    }

    if (sub === 'connect') {
      const url = ctx.args[1];
      if (!url) {
        ctx.stderr = 'Usage: mcp connect <url>\n';
        return 1;
      }
      try {
        const { output } = await mcpConnect(url);
        ctx.stdout = output;
        return 0;
      } catch (err: unknown) {
        ctx.stderr = `Failed to connect: ${(err as Error).message}\n`;
        return 1;
      }
    }

    if (sub === 'disconnect') {
      const conns = getConnections();
      let url = ctx.args[1];
      if (!url) {
        // Disconnect all
        if (conns.size === 0) {
          ctx.stdout = 'No active connections\n';
          return 0;
        }
        let out = '';
        for (const u of [...conns.keys()]) {
          out += await mcpDisconnect(u);
        }
        ctx.stdout = out;
        return 0;
      }
      ctx.stdout = await mcpDisconnect(url);
      return 0;
    }

    if (sub === 'tools') {
      const conns = getConnections();
      const url = ctx.args[1];
      if (url) {
        const conn = conns.get(url);
        if (!conn) {
          ctx.stderr = `Not connected to ${url}\n`;
          return 1;
        }
        let out = `Tools on ${url}:\n`;
        for (const t of conn.tools) {
          out += `  ${t.name}`;
          if (t.description) out += ` — ${t.description}`;
          out += '\n';
        }
        ctx.stdout = out;
        return 0;
      }
      // List all tools across all connections
      if (conns.size === 0) {
        ctx.stdout = 'No active connections. Use: mcp connect <url>\n';
        return 0;
      }
      let out = '';
      for (const [u, conn] of conns) {
        out += `${u} (${conn.tools.length} tools):\n`;
        for (const t of conn.tools) {
          out += `  ${t.name}`;
          if (t.description) out += ` — ${t.description}`;
          out += '\n';
        }
      }
      ctx.stdout = out;
      return 0;
    }

    if (sub === 'call') {
      const argv = ctx.args.slice(1);
      const json = argv[0] === '--json' || argv.at(-1) === '--json';
      if (json) argv.splice(argv[0] === '--json' ? 0 : -1, 1);
      const toolName = argv.shift();
      if (!toolName) {
        ctx.stderr = 'Usage: mcp call [--json] <tool> [json-args]\n';
        return 1;
      }

      const conn = findConnectionForTool(toolName);
      if (!conn) {
        ctx.stderr = `Tool "${toolName}" not found on any connection\n`;
        return 1;
      }

      let args: Record<string, unknown> = {};
      const jsonStr = argv.join(' ');
      if (jsonStr) {
        try {
          args = JSON.parse(jsonStr);
        } catch {
          ctx.stderr = `Invalid JSON arguments: ${jsonStr}\n`;
          return 1;
        }
      }

      try {
        const resp = await jsonRpcRequest(
          conn.url,
          'tools/call',
          { name: toolName, arguments: args },
          conn.sessionId,
        );
        // Update session if it changed
        if (resp.sessionId) conn.sessionId = resp.sessionId;

        const result = resp.result as Record<string, unknown> | undefined;
        const failed = result?.isError === true;
        const content = Array.isArray(result?.content) ? result.content : [];
        const text = content.length ? content.map(item =>
          item?.type === 'text' ? item.text : JSON.stringify(item, null, 2)).join('\n')
          : JSON.stringify(result, null, 2);
        if (json) ctx.stdout = JSON.stringify(result) + '\n';
        if (failed) {
          ctx.stderr = `Tool ${toolName} failed: ${text}\n`;
          return 2;
        }
        if (!json) ctx.stdout = text + '\n';
        return 0;
      } catch (err: unknown) {
        ctx.stderr = `Tool call failed: ${(err as Error).message}\n`;
        return 1;
      }
    }

    if (sub === 'status') {
      const conns = getConnections();
      if (conns.size === 0) {
        ctx.stdout = 'No active MCP connections\n';
        return 0;
      }
      let out = `${conns.size} active connection(s):\n`;
      for (const [url, conn] of conns) {
        const age = Math.round((Date.now() - conn.connectedAt) / 1000);
        out += `  ${url} — ${conn.tools.length} tools, ${age}s ago`;
        if (conn.sessionId) out += `, session: ${conn.sessionId.slice(0, 12)}...`;
        out += '\n';
      }
      ctx.stdout = out;
      return 0;
    }

    ctx.stderr = `Unknown subcommand: ${sub}. Try: mcp help\n`;
    return 1;
  },
};
