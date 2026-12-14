/**
 * Shiro unified server — static files + API proxy + OAuth callback + WebSocket relay
 * + opt-in WebSocket-to-TCP relay for kernel sockets (TABCOMPUTER_TCP_RELAY=1, see docs/NETWORKING.md).
 * Single Node.js process; depends on `ws` (and optionally `undici`).
 */

import { createServer } from 'node:http';
import { readFile, writeFile, stat, readdir, unlink, mkdir, rename, open, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { randomBytes, createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { realpathSync, readFileSync, readdirSync, createReadStream } from 'node:fs';
import { pipeline } from 'node:stream';
import net from 'node:net';
import dns from 'node:dns/promises';
import https from 'node:https';
import http from 'node:http';

const PORT = process.env.PORT || 3000;
const STATIC_DIR = process.env.STATIC_DIR || '/opt/tabcomputer/public';

// --- Cross-origin isolation ---
// COOP same-origin + COEP credentialless make the app page crossOriginIsolated,
// which turns on SharedArrayBuffer and Atomics.wait (needed for blocking
// syscalls from worker processes; see docs/UNIX_COMPAT.md). credentialless
// (not require-corp) lets no-cors CDN loads (Pyodide, esm.sh, fonts) through
// without CORP headers; they just go out without cookies.
// TABCOMPUTER_ISOLATION=0 turns it off.
export function isolationEnabled() {
  return process.env.TABCOMPUTER_ISOLATION !== '0';
}

export function isolationHeaders() {
  if (!isolationEnabled()) return {};
  return {
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-embedder-policy': 'credentialless',
  };
}

// --- MIME types ---
const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.txt': 'text/plain', '.sh': 'text/plain; charset=utf-8',
  '.map': 'application/json', '.mjs': 'application/javascript',
};

// --- API proxy ---
// Node's built-in fetch gives up if response headers take over 5 minutes. A
// non-streaming model call only sends headers when the whole reply is done, so
// long ones died at exactly 5:00 ("fetch failed") and Claude Code sat waiting.
// undici (installed next to server.mjs on the host) lets the proxy wait as long
// as the client does; without it we fall back to the built-in fetch.
let upstreamFetch = fetch;
try {
  const { Agent, fetch: undiciFetch } = await import('undici');
  const dispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
  upstreamFetch = (url, init) => undiciFetch(url, { ...init, dispatcher });
} catch { console.warn('[proxy] undici not installed; upstream calls time out after 5 minutes'); }

const PROXY_TARGETS = {
  'anthropic': 'https://api.anthropic.com',
  'platform': 'https://platform.claude.com',
  'mcp-proxy': 'https://mcp-proxy.anthropic.com',
  // Gemini CLI: Google's API rejects its preflights (custom x-goog headers)
  'gemini': 'https://generativelanguage.googleapis.com',
  'github': 'https://api.github.com',
  // GitHub's OAuth device flow lives on github.com, which has no CORS
  'github-login': 'https://github.com',
};

// Only these paths may be proxied per target (targets not listed are unrestricted)
const PROXY_ALLOWED_PATHS = {
  'github-login': ['/login/device/code', '/login/oauth/access_token'],
};

const SKIP_REQUEST_HEADERS = new Set([
  // hop-by-hop: fetch rejects upgrade/expect (UND_ERR_INVALID_ARG/NOT_SUPPORTED),
  // and nginx adds Upgrade for the /tcp WebSocket, which broke git-proxy POSTs
  'host', 'connection', 'keep-alive', 'transfer-encoding', 'accept-encoding',
  'upgrade', 'expect', 'te', 'trailer', 'proxy-connection', 'proxy-authorization',
  // fetch sets Content-Length from the body; newer Node rejects a caller's
  'content-length',
  'origin', 'referer', 'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site',
  'sec-fetch-user', 'anthropic-dangerous-direct-browser-access',
  'user-agent',  // Browser UA causes API to reject OAuth tokens
]);

// Node fetch auto-decompresses, so strip encoding headers from upstream responses
const SKIP_RESPONSE_HEADERS = new Set([
  'content-encoding', 'content-length', 'transfer-encoding', 'connection',
]);

// The git proxy also drops WWW-Authenticate: a browser answers it with a native
// login prompt that stalls the request (and later ones to the origin). Git
// clients still see the 401 and supply credentials themselves.
const SKIP_GIT_RESPONSE_HEADERS = new Set([...SKIP_RESPONSE_HEADERS, 'www-authenticate']);

const DEFAULT_CORS_ALLOW_HEADERS = [
  'Content-Type',
  'Authorization',
  'x-api-key',
  'anthropic-version',
  'anthropic-beta',
  'anthropic-dangerous-direct-browser-access',
  'x-app',
  'x-stainless-arch',
  'x-stainless-lang',
  'x-stainless-os',
  'x-stainless-package-version',
  'x-stainless-retry-count',
  'x-stainless-runtime',
  'x-stainless-runtime-version',
  'x-stainless-timeout',
  'mcp-session-id',
];

function buildAllowedHeaders(requestHeaders) {
  const requested = String(requestHeaders || '')
    .split(',')
    .map((header) => header.trim())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_CORS_ALLOW_HEADERS, ...requested])).join(', ');
}

export function corsHeaders(origin, requestHeaders) {
  return {
    'access-control-allow-origin': origin || '*',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': buildAllowedHeaders(requestHeaders),
    'access-control-expose-headers': 'x-request-id, request-id, x-oauth-scopes, anthropic-ratelimit-requests-limit, anthropic-ratelimit-requests-remaining, anthropic-ratelimit-tokens-limit, anthropic-ratelimit-tokens-remaining, retry-after, mcp-session-id',
    'access-control-max-age': '86400',
    'vary': 'Origin, Access-Control-Request-Headers',
  };
}

async function handleProxy(req, res, pathAfterApi) {
  const origin = req.headers['origin'];
  const cors = corsHeaders(origin, req.headers['access-control-request-headers']);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }

  // Log all proxy requests for debugging
  console.log(`[proxy] ${req.method} /api/${pathAfterApi}`);

  const slashIdx = pathAfterApi.indexOf('/');
  const target = slashIdx === -1 ? pathAfterApi : pathAfterApi.slice(0, slashIdx);
  const rest = slashIdx === -1 ? '/' : pathAfterApi.slice(slashIdx);
  const base = PROXY_TARGETS[target];

  if (!base) {
    res.writeHead(404, cors);
    return res.end(`Unknown API target: ${target}`);
  }

  const allowed = PROXY_ALLOWED_PATHS[target];
  if (allowed && (!allowed.includes(rest) || req.method !== 'POST')) {
    res.writeHead(403, cors);
    return res.end(`Not allowed: ${req.method} ${target}${rest}`);
  }

  // Collect body
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);

  // Build upstream headers
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (!SKIP_REQUEST_HEADERS.has(k.toLowerCase())) headers[k] = v;
  }
  headers['host'] = new URL(base).host;
  // Replace browser UA with Node.js-like UA to avoid API rejecting OAuth from browsers
  headers['user-agent'] = 'node-fetch/1.0 (+https://github.com/node-fetch/node-fetch)';

  try {
    const url = new URL(rest, base);
    // Preserve query string from original request
    const origUrl = new URL(req.url, 'http://localhost');
    url.search = origUrl.search;

    // One line per model call: size, streaming, and time to first byte of headers
    let callInfo = '';
    if (rest.startsWith('/v1/messages') && body.length) {
      try {
        const j = JSON.parse(body.toString());
        callInfo = ` model=${j.model} stream=${!!j.stream} max_tokens=${j.max_tokens} bytes=${body.length}`;
      } catch { /* not JSON */ }
    }
    const t0 = Date.now();
    const upstream = await upstreamFetch(url.toString(), {
      method: req.method,
      headers,
      body: body.length ? body : undefined,
      duplex: 'half',
    });
    if (callInfo) console.log(`[proxy] messages${callInfo} → ${upstream.status} headers in ${Date.now() - t0}ms`);

    const respHeaders = { ...cors };
    // Allow-listed targets are github.com pages: pass only the body's type. Their
    // headers (long CSP, cookies) overflow nginx's proxy buffer (502) and the page
    // has no use for them.
    const passHeader = allowed ? (k) => k.toLowerCase() === 'content-type' : (k) => !SKIP_RESPONSE_HEADERS.has(k.toLowerCase());
    for (const [k, v] of upstream.headers) {
      if (passHeader(k)) respHeaders[k] = v;
    }
    // Stream event-streams straight through. nginx buffers proxied responses by
    // default, so while a model thinks (only tiny keep-alive pings) the browser saw
    // nothing, not even headers, for minutes, then the whole reply at once.
    if ((upstream.headers.get('content-type') || '').includes('text/event-stream')) {
      respHeaders['x-accel-buffering'] = 'no';
      respHeaders['cache-control'] = 'no-cache';
    }

    console.log(`[proxy] ${req.method} /api/${pathAfterApi} → ${upstream.status}`);
    res.writeHead(upstream.status, respHeaders);
    if (upstream.body) {
      const reader = upstream.body.getReader();
      // For model streams, note how each one ends: an `event: error` from the API
      // (overloaded, etc.), an upstream read failure, or the browser going away.
      const isStream = callInfo && (upstream.headers.get('content-type') || '').includes('text/event-stream');
      let bytes = 0, sawStop = false, apiError = '';
      let clientGone = false;
      res.on('close', () => {
        if (!res.writableFinished) clientGone = true;
        // A non-streaming reply only arrives when complete; say whether it reached the browser
        if (callInfo && !isStream) console.log(`[proxy] reply ${res.writableFinished ? 'delivered' : 'NOT delivered (browser went away)'}: ${bytes} bytes, ${Date.now() - t0}ms`);
      });
      const pump = async () => {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.length;
          if (isStream) {
            const text = Buffer.from(value).toString();
            if (text.includes('message_stop')) sawStop = true;
            const m = text.match(/event: error\ndata: (.*)/);
            if (m) apiError = m[1].slice(0, 300);
          }
          if (clientGone) { reader.cancel().catch(() => {}); break; }
          res.write(value);
        }
        res.end();
      };
      pump().then(() => {
        if (isStream && (!sawStop || apiError || clientGone)) {
          console.log(`[proxy] stream ended early: ${bytes} bytes in ${Date.now() - t0}ms` +
            `${apiError ? ` api error: ${apiError}` : ''}${clientGone ? ' (browser closed it)' : ''}` +
            `${!sawStop && !apiError && !clientGone ? ' (no message_stop from upstream)' : ''}`);
        }
      }, (err) => {
        if (isStream) console.log(`[proxy] stream read failed after ${bytes} bytes in ${Date.now() - t0}ms: ${err?.message || err} ${err?.cause?.code || ''}`);
        res.end();
      });
    } else {
      res.end();
    }
  } catch (err) {
    console.error(`Proxy error [${req.method} ${req.url}]:`, err.message || err, err.cause?.code || err.cause?.message || '');
    res.writeHead(502, { 'content-type': 'application/json', ...cors });
    res.end(JSON.stringify({ error: err.message }));
  }
}

// --- OAuth callback ---
/**
 * JSON as it may stand inside an inline <script>: `<`, `>` and `&` are written
 * as \u escapes, so text from the address can never end the element
 * ("</script>") or open a comment ("<!--"), and U+2028/U+2029 never read as
 * line ends. The value is the same once the script runs.
 */
export function scriptJson(value) {
  return JSON.stringify(value).replace(SCRIPT_UNSAFE, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}
// (the two line separators by their numbers: written out they would end this line)
const SCRIPT_UNSAFE = new RegExp('[<>&' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');

/** What the callback page hands to the tabs: the names an OAuth answer has, and nothing else of the address (src/oauth-flows.ts has the same list) */
export const OAUTH_CALLBACK_PARAMS = ['code', 'state', 'error', 'error_description', 'error_uri', 'iss', 'scope'];

/** The callback's parameters a waiting flow needs: the known names, each a text of at most 4096 characters */
export function oauthCallbackParams(searchParams) {
  const params = {};
  for (const k of OAUTH_CALLBACK_PARAMS) {
    const v = searchParams.get(k);
    if (typeof v === 'string' && v && v.length <= 4096) params[k] = v;
  }
  return params;
}

function handleOAuthCallback(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  // The page tells every open tab of this site (below), so it says only what a flow that waits
  // needs. A tab acts on it only when the state is one it issued; the port is the tab's to know.
  const params = oauthCallbackParams(url.searchParams);

  const html = `<!DOCTYPE html>
<html><head><title>OAuth Callback - Shiro</title></head>
<body><p>Authenticating...</p>
<script>
(function() {
  var params = ${scriptJson(params)};
  var msg = {
    type: 'shiro-oauth-callback',
    code: params.code || '', state: params.state || '',
    params: params
  };
  // COOP same-origin on Shiro severs window.opener once the popup has been to
  // the provider's origin, so also post on a same-origin BroadcastChannel.
  var sent = false;
  if (window.opener) {
    try { window.opener.postMessage(msg, window.location.origin); sent = true; } catch (e) {}
  }
  if (!sent && typeof BroadcastChannel !== 'undefined') {
    var bc = new BroadcastChannel('shiro-oauth-callback');
    bc.postMessage(msg);
    bc.close();
    sent = true;
  }
  if (sent) {
    document.body.innerHTML = '<p>Authentication complete. You can close this window.</p>';
    setTimeout(function() { window.close(); }, 1000);
  } else {
    document.body.innerHTML = '<p>Error: Could not communicate with Shiro.</p>';
  }
})();
</script></body></html>`;

  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...isolationHeaders() });
  res.end(html);
}

// --- Product profiles (docs/PROFILES.md) ---
// profiles/<id>/profile.json says which hosts a product serves and its brand;
// the page reads the same files (src/profile.ts). Read from profiles/ next to
// this script (a checkout) or STATIC_DIR/profiles.json (the build writes it;
// releases carry only dist/ and server.mjs). Without either, nothing is branded.
const PROFILES = (() => {
  try {
    const dir = new URL('./profiles/', import.meta.url);
    const found = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) => { try { return [JSON.parse(readFileSync(new URL(`${d.name}/profile.json`, dir), 'utf8'))]; } catch { return []; } });
    if (found.length) return found;
  } catch {}
  try { return JSON.parse(readFileSync(join(STATIC_DIR, 'profiles.json'), 'utf8')); } catch {}
  return [];
})();

// The same choice as profiles/select.mjs (not imported: a release has no
// profiles/ directory); desktop-wm.test.ts checks the two agree.
function hostMatches(pattern, hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  const p = String(pattern).toLowerCase();
  return p.startsWith('*.') ? h.endsWith(p.slice(1)) : h === p;
}
export function profileFor(host, override, profiles = PROFILES) {
  const hostname = String(host || '').split(':')[0];
  if (override) { const named = profiles.find((p) => p.id === override); if (named) return named; }
  return profiles.find((p) => (p.hosts || []).some((pat) => hostMatches(pat, hostname)))
    ?? profiles.find((p) => p.default) ?? profiles[0] ?? null;
}

// --- Branding of the app shell ---
// Link previews don't run JS, so the shared index.html gets the profile's
// title and meta tags here. A profile without a brand (shiro.computer) keeps
// the page's own.

/** index.html with the brand's title and meta tags, for the profile serving `host`. */
export function brandAppShell(html, host, brand = profileFor(host)?.brand, profile = profileFor(host)) {
  if (!brand) return html;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const url = `https://${brand.domain}/`;
  const tags = [
    `<meta name="description" content="${esc(brand.description)}" />`,
    `<meta property="og:title" content="${esc(brand.name)}" />`,
    `<meta property="og:description" content="${esc(brand.description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(brand.name)}" />`,
    // A picture of the desktop for chat apps' link previews (they never see the part after #)
    ...(brand.image ? [`<meta property="og:image" content="${esc(new URL(brand.image, url).href)}" />`] : []),
    `<meta name="twitter:card" content="${brand.image ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="application-name" content="${esc(brand.name)}" />`,
    `<meta name="apple-mobile-web-app-title" content="${esc(brand.name)}" />`,
  ].join('\n  ');
  let out = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(brand.name)}</title>\n  ${tags}`);
  if (brand.favicon) out = out.replace(/href="\/favicon\.svg"/, `href="${esc(brand.favicon)}"`);
  // The brand's mark, centered while the app loads (inline: no extra request).
  // main.ts removes #boot-mark once the terminal exists.
  const mark = brand.favicon && bootMark(brand.favicon);
  // A profile that opens one app full screen (game.tabcomputer.com, gamefeed.tabcomputer.com) paints that app
  // from the first frame: its colors and bars, over the desktop while it boots; the desktop removes it
  // once the app's window covers the page (src/desktop/index.ts), so the OS never shows on the way
  const shell = profile?.start?.full ? startShell(profile.start.app, mark) : '';
  if (shell) out = out.replace(/<body>/, `<body>\n  ${shell}`);
  else if (mark) out = out.replace(/<body>/, `<body>\n  <div id="boot-mark" aria-hidden="true">${mark}</div>`);
  return out;
}

/** The first frame of a full-screen start app: its background and, for Game Feed, its two bars */
function startShell(app, mark) {
  const bg = app === 'gamefeed' ? '#0c0d13' : '#101118';
  const css = `<style id="start-shell-css">html,body{background:${bg}!important}#start-shell{position:fixed;inset:0;z-index:100002;display:flex;flex-direction:column;background:${bg};color:#eef;font:14px/1.3 system-ui,-apple-system,sans-serif}`
    + '#start-shell .b{display:inline-flex;align-items:center;justify-content:center;min-width:38px;min-height:36px;box-sizing:border-box;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);font:600 15px system-ui,sans-serif}'
    + '#start-shell .bar{display:flex;gap:6px;align-items:center;padding:6px 8px}#start-shell .top{padding-top:max(6px,env(safe-area-inset-top))}#start-shell .bottom{padding-bottom:max(6px,env(safe-area-inset-bottom))}'
    + '#start-shell .new{white-space:nowrap;padding:0 14px;border:0;color:#1a0f12;background:linear-gradient(135deg,#ff5f8f,#ffb347)}#start-shell .in{flex:1;padding:9px 11px;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.06);color:rgba(238,238,255,.5);font:16px system-ui,sans-serif}'
    + '#start-shell .st{font-size:12px;opacity:.8;padding:3px 9px;border-radius:10px;background:rgba(126,240,193,.14)}#start-shell .dot{width:14px;height:14px;min-width:0;min-height:0;border-radius:50%;border:0;background:#febc2e;margin:0 4px}'
    + '#boot-mark{z-index:100003}@media (max-width:420px){#start-shell .name{display:none}}</style>';
  if (app === 'gamefeed') {
    return `${css}<div id="start-shell" aria-hidden="true"><div class="bar top"><span class="b dot"></span><span class="b" style="opacity:.35">◀</span><span class="b" style="opacity:.35">▶</span><b class="name" style="margin:0 4px">Game Feed</b><span class="st">loading…</span><span style="flex:1"></span><span class="b new">⟳ New</span></div><div style="flex:1"></div><div class="bar bottom"><span class="in">Add a prompt…</span><span class="b">Add</span></div></div>`;
  }
  return `${css}<div id="start-shell" aria-hidden="true"></div>${mark ? `<div id="boot-mark" aria-hidden="true">${mark}</div>` : ''}`;
}

/** An SVG favicon as an inline mark in currentColor (its own color and dark-mode style dropped) */
const bootMarks = new Map();
function bootMark(favicon) {
  if (!/^\/[\w.-]+\.svg$/.test(favicon)) return '';
  if (bootMarks.has(favicon)) return bootMarks.get(favicon);
  let svg = '';
  for (const at of [new URL('./public' + favicon, import.meta.url), join(STATIC_DIR, favicon)]) {
    try { svg = readFileSync(at, 'utf8'); break; } catch {}
  }
  svg = svg.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/(<svg\b[^>]*?)\s+color="[^"]*"/, '$1').trim();
  if (!/^<svg\b[\s\S]*<\/svg>$/.test(svg) || /<script|\son\w+=/i.test(svg)) svg = '';
  bootMarks.set(favicon, svg);
  return svg;
}

// --- Guests (docs/research/GUEST_PROFILE.md) ---
// A guest is the app on an origin of its own, `guest--<name>[--<flags>].<base>`
// (src/guest.ts parses the same label), so the browser keeps its storage apart
// from the main profile's. Flags: `t` thrown away (the page's business), `x`
// no network: this server then refuses its proxies and the relay to that host,
// and to that Origin on any host, and sends a CSP that stops the page's own
// requests to other sites. The mode is in the hostname because script in the
// guest cannot change its origin.
//   TABCOMPUTER_GUESTS=1          guests under the brand domain (https://guest--x.<domain>);
//                                 localhost has them without it; 0 turns them off
//   TABCOMPUTER_GUEST_ORIGIN      another template, e.g. https://{guest}.example-guests.com
// Off (the default away from localhost), a guest hostname is an ordinary host.
const GUEST_LABEL = /^guest--([a-z0-9]{1,32})(?:--(t|x|tx))?$/;

export function parseGuestLabel(label) {
  const m = GUEST_LABEL.exec(String(label || '').toLowerCase());
  if (!m) return null;
  const flags = m[2] || '';
  return { label: m[0], name: m[1], ephemeral: flags.includes('t'), noNetwork: flags.includes('x') };
}

/** { template, scheme, suffix } for the app host or guest host `hostHeader`, or null when guests are off. */
export function guestConfigFor(hostHeader, env = process.env, brand = profileFor(hostHeader)?.brand) {
  if (env.TABCOMPUTER_GUESTS === '0') return null;
  const host = String(hostHeader || '').toLowerCase();
  let template = env.TABCOMPUTER_GUEST_ORIGIN || '';
  if (!template) {
    const local = /^((?:[a-z0-9-]+\.)*localhost)(:\d+)?$/.exec(host);
    const domain = String(brand?.domain || '').toLowerCase();
    if (local) {
      // A guest's own host answers with the template it was made from
      const first = local[1].split('.')[0];
      const base = parseGuestLabel(first) ? local[1].slice(first.length + 1) : local[1];
      template = `http://{guest}.${base}${local[2] || ''}`;
    } else if (env.TABCOMPUTER_GUESTS === '1' && domain && (host === domain || host.endsWith('.' + domain))) {
      template = `https://{guest}.${domain}`;
    } else return null;
  }
  template = template.toLowerCase().replace(/\/+$/, '');
  const tm = /^(https?):\/\/\{guest\}\.([a-z0-9.-]+(?::\d+)?)$/.exec(template);
  return tm ? { template, scheme: tm[1], suffix: tm[2] } : null;
}

/** The guest `host` (a Host header, or an Origin's host) is under `cfg`, or null. */
export function guestOfHost(host, cfg) {
  if (!cfg || !host) return null;
  const h = String(host).toLowerCase();
  if (!h.endsWith('.' + cfg.suffix)) return null;
  return parseGuestLabel(h.slice(0, -cfg.suffix.length - 1));
}

/**
 * The guest a request comes from: its Host, or else its Origin (a guest's page
 * calling another host of this server). `via` says which.
 */
export function guestOfRequest(req, cfg = guestConfigFor(req.headers.host)) {
  if (!cfg) return null;
  const byHost = guestOfHost(req.headers.host, cfg);
  if (byHost) return { ...byHost, via: 'host' };
  const origin = req.headers['origin'];
  if (!origin) return null;
  let oh = '';
  try { const u = new URL(origin); if (u.protocol === cfg.scheme + ':') oh = u.host; } catch { /* bad origin */ }
  const byOrigin = guestOfHost(oh, cfg);
  return byOrigin ? { ...byOrigin, via: 'origin' } : null;
}

// This server's routes that reach other hosts, or carry data between clients
const GUEST_NETWORK_ROUTES = ['/api', '/tcp', '/wisp', '/git-proxy', '/offer', '/answer', '/relay', '/oauth', '/channel', '/browse/fetch'];
const underRoute = (pathname, route) => pathname === route || pathname.startsWith(route + '/');

/** Why this server won't do `method pathname` for `guest`, or '' when it will. */
export function guestRefusal(guest, method, pathname) {
  if (!guest) return '';
  // The device flow hands a token to whoever started it: never to a guest
  if (underRoute(pathname, '/api/github-login')) return 'sign-in is not offered to a guest';
  if (!guest.noNetwork) return '';
  if (GUEST_NETWORK_ROUTES.some((r) => underRoute(pathname, r))) return 'this guest has no network';
  if (method !== 'GET' && method !== 'HEAD') return 'this guest has no network';
  return '';
}

// A no-network guest's page may load only this host's own files. The inline
// entry chunk, node-compat's eval and blob Workers need the unsafe-* and blob:
// sources: the policy is about where requests go, not about script injection.
// Nothing here stops the page navigating itself to another address.
const GUEST_NO_NETWORK_CSP = [
  "default-src 'self' blob: data:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' blob: data:",
  "form-action 'self'",
  "webrtc 'block'",
].join('; ');

/** Response headers for a guest host's pages and scripts (Workers take their policy from their script). */
export function guestHeaders(guest) {
  if (!guest || guest.via === 'origin') return {};
  return {
    'origin-agent-cluster': '?1',
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex',
    ...(guest.noNetwork ? { 'content-security-policy': GUEST_NO_NETWORK_CSP } : {}),
  };
}

/**
 * True when the app shell is asked for as a frame of another origin of the
 * same site. A guest under the brand domain is same-site with the main
 * profile, so such a frame would run with the main profile's own storage.
 */
export function sameSiteFrame(req) {
  const dest = String(req.headers['sec-fetch-dest'] || '');
  return req.headers['sec-fetch-site'] === 'same-site' && ['iframe', 'frame', 'embed', 'object', 'fencedframe'].includes(dest);
}

/** First path segments the app never reads as /<user>/<repo> (src/guest.ts RESERVED_PATHS; guest.test.ts checks the two agree) */
export const REPO_LINK_RESERVED = ['s', 'api', 'oauth', 'offer', 'answer', 'git-proxy', 'channel', 'assets', 'guest', 'browse', 'tcp', 'wisp', 'unkernel', 'relay', 'debian', 'claude-releases', 'claude-vm-layout', 'apps', 'apphost'];

/**
 * A page address below the root that the app acts on (inboundCodeLink in
 * src/guest.ts): a shared seed, where this server keeps them, or a
 * repository. Only these get the app shell's base element.
 */
export function appLinkPath(pathname, seedShare = process.env.TABCOMPUTER_SEED_SHARE === '1') {
  if (/^\/s\/[a-z0-9]{4,16}$/.test(pathname)) return seedShare ? 'seed' : null;
  const m = /^\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)\/?$/.exec(pathname);
  return m && !REPO_LINK_RESERVED.includes(m[1].toLowerCase()) ? 'repo' : null;
}

/**
 * A repository link whose name has a dot (`/socketio/socket.io`, `/vercel/next.js`): the
 * app shell, though the address looks like a file. Never under a folder of the site's own,
 * where a missing file stays a 404.
 */
async function dottedRepoLink(pathname) {
  if (appLinkPath(pathname) !== 'repo') return false;
  try { await stat(join(STATIC_DIR, pathname.split('/')[1])); return false; } catch { return true; }
}

// --- Static file server ---
async function handleStatic(req, res, guest = null, guests = null) {
  let pathname = new URL(req.url, 'http://localhost').pathname;
  let filePath = join(STATIC_DIR, pathname);
  const requestExt = extname(pathname);
  const staticHeaders = {
    'access-control-allow-origin': '*',
    'cross-origin-resource-policy': 'cross-origin',
    ...guestHeaders(guest),
  };

  try {
    const s = await stat(filePath);
    if (s.isDirectory()) filePath = join(filePath, 'index.html');
  } catch {
    if (pathname.startsWith('/assets/') || (requestExt && !(await dottedRepoLink(pathname)))) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...staticHeaders });
      return res.end('Not found');
    }
    // Try .html extension (e.g. /about → about.html)
    try {
      await stat(filePath + '.html');
      filePath = filePath + '.html';
    } catch {
      // Fall through to index.html for SPA routing
      filePath = join(STATIC_DIR, 'index.html');
    }
  }

  try {
    let data = await readFile(filePath);
    const ext = extname(filePath);
    // Isolation headers go on the app shell (index.html, also the SPA fallback for
    // /s/:id) and on scripts, which a same-origin Worker needs to start inside an
    // isolated page. The public/*.html docs pages stay unisolated: they embed
    // the app in iframes and need nothing from SharedArrayBuffer.
    const isAppShell = filePath === join(STATIC_DIR, 'index.html');
    if (isAppShell && guests && !guest && sameSiteFrame(req)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('tabcomputer does not load in a frame of another site under this domain.');
    }
    const isolation = isAppShell || ext === '.js' || ext === '.mjs' ? isolationHeaders() : {};
    if (isAppShell) {
      const override = new URL(req.url, 'http://localhost').searchParams.get('profile');
      let html = brandAppShell(data.toString('utf8'), req.headers['host'], profileFor(req.headers['host'], override)?.brand, profileFor(req.headers['host'], override));
      // The shell names its entry relative to the page ("./assets/…"): under /s/<id>
      // that is /s/assets/…, a 404, and the app never starts. A base element makes it
      // the root again, for the addresses the app acts on (appLinkPath). The app asks
      // before such a link imports or runs anything (src/inbound-link.ts, tabcomputer#116).
      if (appLinkPath(new URL(req.url, 'http://localhost').pathname) && !/<base\b/i.test(html)) {
        html = html.replace(/<head([^>]*)>/i, '<head$1>\n  <base href="/">');
      }
      data = Buffer.from(html);
    }
    // The streamed Debian rootfs's chunks are content-addressed (named by sha256),
    // and so are the engines' hashed wasm copies and versioned Blink directories
    // (vite-plugin-engines.ts) and
    // vite's /assets/ (name-HASH.ext). Everything else, the app shell above all,
    // is revalidated on every load so a reload always gets the deployed build.
    const immutable = pathname.startsWith('/debian/chunks/') || pathname.startsWith('/assets/')
      || /^\/engines\/.*\.[0-9a-f]{12}\.wasm$/.test(pathname)
      || /^\/engines\/blink\/v-[0-9a-f]{12}\//.test(pathname)
      ? { 'cache-control': 'public, max-age=31536000, immutable' } : { 'cache-control': 'no-cache' };
    // A brotli copy made by the build (vite-plugin-precompress.ts: PostgreSQL's
    // wasm and data), for a browser that takes it
    let encoding = {};
    if (pathname.startsWith('/assets/') && /\bbr\b/.test(String(req.headers['accept-encoding'] || ''))) {
      try {
        data = await readFile(filePath + '.br');
        encoding = { 'content-encoding': 'br', vary: 'accept-encoding' };
      } catch { /* no copy: the file as it is */ }
    }
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', ...staticHeaders, ...isolation, ...immutable, ...encoding });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...staticHeaders });
    res.end('Not found');
  }
}

// --- Toolchain layers (docs/DEBIAN.md "Toolchain layers") ---
// scripts/debian/build-layers.sh writes them (index.json, <id>/layer.json and
// index, chunks/<sha256>.gz). They are large, so they live outside the
// release: TABCOMPUTER_DEBIAN_LAYERS names the directory. Unset, /debian/layers/
// is whatever STATIC_DIR has there.
const DEBIAN_LAYERS = process.env.TABCOMPUTER_DEBIAN_LAYERS || '';

async function handleDebianLayers(req, res, rel) {
  const headers = { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' };
  // (sets/…: the package layers below, a tree of their own with its own chunks)
  if (!/^(?:sets\/)?(index\.json|[a-z0-9-]+\/(layer\.json|index-[0-9a-f]+\.json\.gz)|chunks\/[0-9a-f]{64}\.gz)$/.test(rel)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...headers });
    return res.end('Not found');
  }
  try {
    const data = await readFile(join(DEBIAN_LAYERS, rel));
    // Chunks and indexes are content-addressed; the catalog and manifests change with a rebuild
    const cache = rel.endsWith('.gz') ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'content-type': rel.endsWith('.json') ? 'application/json' : 'application/gzip', 'cache-control': cache, ...headers });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...headers });
    res.end('Not found');
  }
}

// --- Package layers (docs/DEBIAN.md "Package layers") ---
// A layer for any set of Debian packages, built the first time a tab asks:
//
//   GET /debian/layers/set?base=ROOTFS_ID&packages=a,b[&build=0]
//
// answers with JSON whose `state` is one of
//   ready        { key, base: '/debian/layers/sets/', layer }   apply it as a toolchain layer
//   queued       { key, ahead }                                 ask again
//   building     { key, phase, done, total }                    ask again
//   failed       { key, reason, message }                       use apt
//   unavailable  { reason, message[, unknown] }                 use apt
// A set's key is the Debian base, its snapshot and the sorted names, so two
// apps that need the same packages share one layer. The layer is what
// scripts/debian/build-layers.sh makes for a toolchain set, made by
// scripts/debian/build-set.sh: apt and dpkg run natively in a chroot of the
// base tabs install, and what changed is packed
// (TABCOMPUTER_DEBIAN_LAYERS/sets/<key>/, chunks in sets/chunks/).
//
// What a request can cause is small on purpose. Names must be Debian package
// names (a grammar; never a version, a file or an option), at most
// `maxNames` of them, none of a kind that touches the machine it is
// configured on (PACKAGE_REFUSED), and, once the builder has listed the
// archive, names the pinned snapshot's main archive has. The names reach the
// builder as a JSON file and as nothing else. One build runs at a time; the
// queue, the builds one address may have waiting and may start in an hour,
// a build's download size and time, and the disk all sets take together
// (least recently used go first) are capped. The builder is off unless
// TABCOMPUTER_LAYER_BUILDER=1: a server without it still serves the sets it
// has (the ones release.sh builds at deploy) and answers `unavailable` for
// the rest, and the tab uses apt.
//
//   TABCOMPUTER_LAYER_BUILDER=1             build on request (needs root, systemd, Linux)
//   TABCOMPUTER_LAYER_BUILDER_TOOLS         build-set.sh and its helpers (default /opt/tabcomputer/set-build/tools)
//   TABCOMPUTER_LAYER_BUILDER_WORK          scratch directory (default /opt/tabcomputer/set-build)
//   TABCOMPUTER_LAYER_BUILDER_CMD           a JSON array to run instead of systemd-run (the key is appended)
//   TABCOMPUTER_LAYER_SET_MAX_NAMES         12     names in one request
//   TABCOMPUTER_LAYER_SET_MAX_PACKAGES      400    packages a set may install, dependencies included
//   TABCOMPUTER_LAYER_SET_MAX_DEB_MB        200    their .debs together
//   TABCOMPUTER_LAYER_SETS_MAX_MB           3072   chunks of all sets on disk
//   TABCOMPUTER_LAYER_QUEUE                 8      builds waiting
//   TABCOMPUTER_LAYER_PER_ADDRESS           2      builds one address has waiting or running
//   TABCOMPUTER_LAYER_PER_ADDRESS_HOUR      6      builds one address starts in an hour
//   TABCOMPUTER_LAYER_PER_ADDRESS_MINUTES   20     minutes of building one address may use in an hour
//   TABCOMPUTER_LAYER_BUILD_SECONDS         900    a build's time limit

/**
 * A Debian binary package name (Debian policy 5.6.1), at most 63 characters.
 * It ends in a letter, a digit or `+`: to apt a last `-` means "remove", and
 * no package's name ends in `-` or `.`.
 */
export const PACKAGE_NAME = /^[a-z0-9][a-z0-9+.-]{0,61}[a-z0-9+]$/;
/**
 * Packages never built on request: they act on the machine they are
 * configured on (kernels, boot loaders, init, device and storage managers,
 * kernel modules, containers and hypervisors, firmware) and do nothing in a
 * tab. build-set.sh checks everything the set installs against this too.
 */
export const PACKAGE_REFUSED = /^(?:linux-(?:image|headers|modules|kbuild|base)|grub|lilo|syslinux|extlinux|shim-|systemd-boot|systemd-sysv$|sysvinit|runit-init|init$|initramfs-tools|dracut|udev$|eudev|kmod$|dkms$|.+-dkms$|firmware-|mdadm$|lvm2$|cryptsetup|open-iscsi|multipath-tools|zfs|btrfs-progs$|docker|containerd|runc$|podman$|lxc|lxd|incus|libvirt-daemon|qemu-system|virtualbox|xen-|kexec-tools|apparmor$|selinux-|ufw$|iptables-persistent|nftables$|openssh-server$|ifupdown|network-manager$|netplan)/;

/** The names of a set in their one order, or why they are not a set: { ok, names } | { ok: false, reason, message } */
export function packageSetNames(list, maxNames = 12) {
  const names = [...new Set((Array.isArray(list) ? list : String(list ?? '').split(/[\s,]+/)).map((n) => String(n)).filter(Boolean))].sort();
  if (!names.length) return { ok: false, reason: 'bad-name', message: 'No package was named.' };
  for (const n of names) {
    if (!PACKAGE_NAME.test(n)) return { ok: false, reason: 'bad-name', message: `"${n.slice(0, 64)}" is not a Debian package name.` };
  }
  if (names.length > maxNames) return { ok: false, reason: 'too-many', message: `A set has at most ${maxNames} packages; this one names ${names.length}.` };
  const refused = names.filter((n) => PACKAGE_REFUSED.test(n));
  if (refused.length) return { ok: false, reason: 'not-allowed', message: `${refused.join(', ')} ${refused.length > 1 ? 'are' : 'is'} not built on this server.` };
  return { ok: true, names };
}

/** The key of a set: the base rootfs, its snapshot and the sorted names (scripts/debian/set-key.mjs is the builder's copy). */
export function packageSetKey(baseId, snapshot, names) {
  return 'p-' + createHash('sha256').update(`${baseId}\n${snapshot}\n${[...names].sort().join(' ')}\n`).digest('hex').slice(0, 24);
}

export function packageLayersConfig(env = process.env) {
  const int = (v, d) => (Number.isFinite(Number(v)) && String(v ?? '').trim() !== '' ? Number(v) : d);
  let cmd = null;
  try { const c = JSON.parse(env.TABCOMPUTER_LAYER_BUILDER_CMD || 'null'); if (Array.isArray(c) && c.length && c.every((s) => typeof s === 'string')) cmd = c; } catch { /* not a command */ }
  const layers = env.TABCOMPUTER_DEBIAN_LAYERS || '';
  return {
    dir: layers ? join(layers, 'sets') : '',
    rootfs: join(env.STATIC_DIR || '/opt/tabcomputer/public', 'debian'),
    builder: env.TABCOMPUTER_LAYER_BUILDER === '1' && !!layers,
    tools: env.TABCOMPUTER_LAYER_BUILDER_TOOLS || '/opt/tabcomputer/set-build/tools',
    work: env.TABCOMPUTER_LAYER_BUILDER_WORK || '/opt/tabcomputer/set-build',
    cmd,
    maxNames: int(env.TABCOMPUTER_LAYER_SET_MAX_NAMES, 12),
    maxPackages: int(env.TABCOMPUTER_LAYER_SET_MAX_PACKAGES, 400),
    maxDebMb: int(env.TABCOMPUTER_LAYER_SET_MAX_DEB_MB, 200),
    maxDiskMb: int(env.TABCOMPUTER_LAYER_SETS_MAX_MB, 3072),
    queue: int(env.TABCOMPUTER_LAYER_QUEUE, 8),
    perAddress: int(env.TABCOMPUTER_LAYER_PER_ADDRESS, 2),
    perAddressHour: int(env.TABCOMPUTER_LAYER_PER_ADDRESS_HOUR, 6),
    perAddressMinutes: int(env.TABCOMPUTER_LAYER_PER_ADDRESS_MINUTES, 20),
    buildSeconds: int(env.TABCOMPUTER_LAYER_BUILD_SECONDS, 900),
    failedMs: 10 * 60_000,
    trustProxy: env.TABCOMPUTER_TRUST_PROXY || 'loopback',
  };
}

/**
 * The builder's process for one set. `spec` is the JSON file that names the
 * packages; nothing of the request is on the command line but the key (hex).
 * By default a transient systemd unit, as release.sh runs the toolchain
 * builder: its own mount namespace, idle priority, half a CPU, and for a
 * requested set a memory and a time limit and no device but the standard ones.
 */
export function packageBuildCommand(cfg, key, spec) {
  const env = {
    BASE: cfg.rootfs, OUT: cfg.dir, WORK: cfg.work, SPEC: spec,
    TC_SET_MAX_PACKAGES: String(cfg.maxPackages), TC_SET_MAX_DEB_MB: String(cfg.maxDebMb), TC_SETS_MAX_MB: String(cfg.maxDiskMb),
    TC_SET_REFUSE: PACKAGE_REFUSED.source,
  };
  const script = join(cfg.tools, 'build-set.sh');
  if (cfg.cmd) return { file: cfg.cmd[0], args: [...cfg.cmd.slice(1), key], env };
  return {
    file: 'systemd-run',
    args: [
      `--unit=tabcomputer-set-${key}`, '--wait', '--pipe', '--collect', '--quiet',
      '-p', 'PrivateMounts=yes', '-p', 'PrivateDevices=yes', '-p', 'Nice=19', '-p', 'IOSchedulingClass=idle', '-p', 'CPUQuota=50%',
      '-p', 'MemoryMax=900M', '-p', `RuntimeMaxSec=${cfg.buildSeconds}`,
      ...Object.entries(env).flatMap(([k, v]) => ['-E', `${k}=${v}`]),
      'bash', script, key,
    ],
    env: {},
  };
}

/** The address a request came from: the proxy's word for it when the peer is the proxy (as the TCP relay reads it). */
function requestAddress(req, trustProxy) {
  const peer = req.socket?.remoteAddress || '';
  const loop = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  if (trustProxy === 'always' || (trustProxy === 'loopback' && loop)) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1];
  }
  return peer;
}

export function createPackageLayers(cfg = packageLayersConfig(), { spawnFn = null, log = console.log, now = () => Date.now() } = {}) {
  /** key → { key, names, state: 'queued'|'building'|'failed', phase, done, total, addresses, reason, message, at } */
  const jobs = new Map();
  const queue = [];
  let current = null;
  /** address → times its builds started */
  const started = new Map();
  /** address → [{ at, ms }]: how long each of its builds ran, by when it ended */
  const spent = new Map();
  /** The building time an address has used in the last hour, the build it has running included */
  const spentMs = (address) => (spent.get(address) || []).filter((s) => now() - s.at < 3600_000).reduce((n, s) => n + s.ms, 0)
    + (current?.payers?.includes(address) ? now() - current.at : 0);
  let rootfs = null, rootfsAt = 0;
  let known = null, knownAt = 0;

  /** The base tabs install from this server: { id, snapshot }, or null when it ships none. */
  async function base() {
    if (rootfs && now() - rootfsAt < 60_000) return rootfs;
    try {
      const m = JSON.parse(await readFile(join(cfg.rootfs, 'rootfs.json'), 'utf8'));
      rootfs = typeof m.id === 'string' && typeof m.snapshot === 'string' ? { id: m.id, snapshot: m.snapshot } : null;
    } catch { rootfs = null; }
    rootfsAt = now();
    return rootfs;
  }

  /** The archive's package names, once the builder has written them (sets/names.txt); null until then. */
  async function archiveNames() {
    if (!cfg.dir) return null;
    try {
      const st = await stat(join(cfg.dir, 'names.txt'));
      if (!known || st.mtimeMs !== knownAt) {
        known = new Set((await readFile(join(cfg.dir, 'names.txt'), 'utf8')).split('\n').filter(Boolean));
        knownAt = st.mtimeMs;
      }
    } catch { known = null; }
    return known && known.size > 1000 ? known : null;
  }

  /** A built set's manifest, when it is for this server's base. */
  async function built(key, baseId) {
    if (!cfg.dir) return null;
    const file = join(cfg.dir, key, 'layer.json');
    try {
      const m = JSON.parse(await readFile(file, 'utf8'));
      if (m.kind !== 'layer' || m.name !== key || m.base !== baseId) return null;
      // Used now: the sets used longest ago are the first removed when the disk cap is reached
      const t = new Date(now());
      const st = await stat(file);
      if (now() - st.mtimeMs > 60_000) await utimes(file, t, t).catch(() => {});
      return m;
    } catch { return null; }
  }

  function progress(job, line) {
    const m = /^::tc:: (\w+)(?: (.*))?$/.exec(line);
    if (m) {
      if (m[1] === 'phase') { job.phase = m[2]; job.done = 0; }
      else if (m[1] === 'total') job.total = Number(m[2]) || 0;
      else if (m[1] === 'waiting') job.phase = 'waiting';
      else if (m[1] === 'refused') {
        const sp = (m[2] || '').indexOf(' ');
        job.reason = sp > 0 ? m[2].slice(0, sp) : (m[2] || 'refused');
        job.message = sp > 0 ? m[2].slice(sp + 1) : 'The builder refused this set.';
      }
      return;
    }
    if (job.phase === 'downloading' && /^Get:\d+ /.test(line)) job.done = Math.min(job.done + 1, job.total || Infinity);
    else if (job.phase === 'installing' && /^Setting up /.test(line)) job.done = Math.min(job.done + 1, job.total || Infinity);
    else if (/^E: Unable to locate package |^E: Package '.*' has no installation candidate/.test(line)) {
      job.reason = 'unknown-package';
      job.message = line.replace(/^E: /, '') + '.';
    }
  }

  async function run(job) {
    current = job;
    job.state = 'building'; job.phase = 'starting'; job.done = 0; job.total = 0; job.at = now();
    // Who asked for it before it started: they are the ones its time counts against
    job.payers = [...job.addresses];
    const startedAt = job.at;
    for (const a of job.payers) started.set(a, [...(started.get(a) || []), now()]);
    let code = 1;
    let spec = '';
    try {
      const specs = join(cfg.work, 'specs');
      await mkdir(specs, { recursive: true });
      await mkdir(cfg.dir, { recursive: true });
      spec = join(specs, `${job.key}.json`);
      await writeFile(spec, JSON.stringify({ format: 1, layers: { [job.key]: { title: job.names.join(', '), description: 'Debian packages', packages: job.names } } }) + '\n');
      const c = packageBuildCommand(cfg, job.key, spec);
      log(`[layers] building ${job.key}: ${job.names.join(' ')}`);
      const spawn = spawnFn || (await import('node:child_process')).spawn;
      code = await new Promise((done) => {
        const p = spawn(c.file, c.args, { env: { ...process.env, ...c.env }, stdio: ['ignore', 'pipe', 'pipe'] });
        job.proc = p;
        let buf = '';
        const feed = (d) => {
          const parts = (buf + d).split('\n');
          buf = parts.pop() ?? '';
          for (const l of parts) progress(job, l.replace(/\r$/, ''));
        };
        p.stdout?.setEncoding('utf8').on('data', feed);
        p.stderr?.setEncoding('utf8').on('data', feed);
        const timer = setTimeout(() => { job.reason = 'timeout'; job.message = 'The build took too long.'; p.kill('SIGTERM'); }, (cfg.buildSeconds + 30) * 1000);
        p.on('error', (e) => { clearTimeout(timer); job.message = `The builder did not start (${e.code || e.message}).`; job.reason = 'no-builder'; done(127); });
        p.on('close', (c2) => { clearTimeout(timer); if (buf) progress(job, buf); done(c2 ?? 1); });
      });
    } catch (e) {
      job.message = `The builder did not start (${e.code || e.message}).`; job.reason = 'no-builder';
    }
    delete job.proc;
    // The spec was the builder's input and nothing reads it again
    if (spec) await rm(spec, { force: true }).catch(() => {});
    const ms = Math.max(0, now() - startedAt);
    for (const a of job.payers) spent.set(a, [...(spent.get(a) || []), { at: now(), ms }]);
    const ok = code === 0 && !!(await built(job.key, job.baseId));
    log(`[layers] ${job.key}: ${ok ? 'built' : `failed (exit ${code}${job.reason ? `, ${job.reason}` : ''})`} in ${Math.round((now() - job.at) / 1000)} s`);
    if (ok) jobs.delete(job.key);
    else {
      job.state = 'failed'; job.at = now();
      job.reason ||= 'failed';
      job.message ||= 'The build failed.';
    }
    current = null;
    const next = queue.shift();
    if (next) void run(next);
  }

  /** What to tell a tab that asks for `packages` on the Debian base `baseId`. */
  async function request({ packages, baseId, address = '', build = true }) {
    const set = packageSetNames(packages, cfg.maxNames);
    if (!set.ok) return { state: 'unavailable', reason: set.reason, message: set.message };
    // What is remembered stays small: failures for ten minutes, an address's builds for an hour
    for (const [k, j] of jobs) if (j.state === 'failed' && now() - j.at >= cfg.failedMs) jobs.delete(k);
    for (const [a, times] of started) if (!times.some((t) => now() - t < 3600_000)) started.delete(a);
    for (const [a, list] of spent) if (!list.some((s) => now() - s.at < 3600_000)) spent.delete(a);
    const b = await base();
    if (!b) return { state: 'unavailable', reason: 'no-builder', message: 'This server has no Debian base.' };
    if (baseId && baseId !== b.id) return { state: 'unavailable', reason: 'base', message: 'This server builds for another Debian base than this tab has.' };
    const key = packageSetKey(b.id, b.snapshot, set.names);
    // layer.json can appear before the builder exits. Poll the active job
    // until run() checks its exit and cleans up the build's input.
    const active = jobs.get(key);
    if (active?.state === 'building') {
      active.addresses.add(address);
      return { state: 'building', key, phase: active.phase, done: active.done, total: active.total };
    }
    const layer = await built(key, b.id);
    if (layer && !jobs.has(key)) return { state: 'ready', key, base: '/debian/layers/sets/', layer: { title: set.names.join(', '), description: 'Debian packages', requested: set.names, ...layer } };
    const names = await archiveNames();
    const unknown = names ? set.names.filter((n) => !names.has(n)) : [];
    if (unknown.length) {
      return { state: 'unavailable', reason: 'unknown-package', unknown, message: `${unknown.join(', ')} ${unknown.length > 1 ? 'are' : 'is'} not in Debian's main archive under ${unknown.length > 1 ? 'those names' : 'that name'}.` };
    }
    let job = jobs.get(key);
    if (job?.state === 'failed') {
      if (now() - job.at < cfg.failedMs) return { state: 'failed', key, reason: job.reason, message: job.message };
      jobs.delete(key); job = undefined;
    }
    if (!job) {
      if (!cfg.builder) return { state: 'unavailable', reason: 'no-builder', message: 'This server does not build package sets.' };
      if (!build) return { state: 'unavailable', reason: 'not-built', message: 'This set is not built yet.' };
      const mine = [...jobs.values()].filter((j) => j.state !== 'failed' && j.addresses.has(address)).length;
      if (mine >= cfg.perAddress) return { state: 'unavailable', reason: 'busy', message: `This address already has ${mine} builds waiting.` };
      const recent = (started.get(address) || []).filter((t) => now() - t < 3600_000);
      started.set(address, recent);
      if (recent.length >= cfg.perAddressHour) return { state: 'unavailable', reason: 'rate', message: 'This address has asked for many builds this hour.' };
      // One builder serves everyone: an address gets a share of each hour, however few builds it took
      if (spentMs(address) >= cfg.perAddressMinutes * 60_000) return { state: 'unavailable', reason: 'rate', message: 'This address has used its share of the builder this hour.' };
      if (queue.length >= cfg.queue) return { state: 'unavailable', reason: 'busy', message: 'The builder has a full queue.' };
      job = { key, names: set.names, baseId: b.id, state: 'queued', phase: 'queued', done: 0, total: 0, addresses: new Set([address]), reason: '', message: '', at: now() };
      jobs.set(key, job);
      if (current) queue.push(job); else void run(job);
    } else {
      job.addresses.add(address);
    }
    if (job.state === 'queued') return { state: 'queued', key, ahead: queue.indexOf(job) + 1 };
    return { state: 'building', key, phase: job.phase, done: job.done, total: job.total };
  }

  async function handle(req, res, url) {
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' };
    if (req.method !== 'GET') { res.writeHead(405, headers); return res.end(JSON.stringify({ state: 'unavailable', reason: 'bad-request', message: 'GET only.' })); }
    const packages = (url.searchParams.get('packages') || '').slice(0, 2000);
    let answer;
    try {
      answer = await request({ packages, baseId: (url.searchParams.get('base') || '').slice(0, 64), address: requestAddress(req, cfg.trustProxy), build: url.searchParams.get('build') !== '0' });
    } catch (e) {
      log(`[layers] request failed: ${e.message}`);
      answer = { state: 'unavailable', reason: 'failed', message: 'The server could not answer.' };
    }
    res.writeHead(200, headers);
    res.end(JSON.stringify(answer));
  }

  return {
    request, handle,
    stats: () => ({ building: current?.key ?? null, queued: queue.map((j) => j.key), failed: [...jobs.values()].filter((j) => j.state === 'failed').map((j) => j.key) }),
    close() { queue.length = 0; current?.proc?.kill('SIGTERM'); },
  };
}

const packageLayers = createPackageLayers();

// --- Debian package mirror (docs/DEBIAN.md "Package mirror") ---
// apt inside the page fetches http://HOST/PATH as /debian/mirror/HOST/PATH
// (src/debian/apt-method.ts), so it needs no TCP relay. Only the hosts in
// TABCOMPUTER_DEBIAN_MIRRORS are served ("host=https://upstream,host2=..."; by
// default deb.debian.org and security.debian.org from their own CDNs), and
// only archive paths (dists/, pool/). apt verifies everything against the
// signed InRelease, so the mirror needs no trust (the GUI apps check each
// .deb's sha256 themselves). Files under pool/ and by-hash/ are immutable;
// other index files are kept for TABCOMPUTER_DEBIAN_INDEX_TTL seconds (default
// 600). A deb.debian.org pool file the mirror no longer has comes from
// TABCOMPUTER_DEBIAN_SNAPSHOT.
// /debian/pool/PATH (the GUI apps' URL) is /debian/mirror/deb.debian.org/debian/pool/PATH.
//
// A file goes from the upstream to a temporary file and from the file to the
// tab: the server never holds one in memory. What a request can cost is capped:
//   TABCOMPUTER_DEBIAN_CACHE            the copies (default $TMPDIR/shiro-debian, which a reboot
//                                       empties). The server makes it; the directory is the mirror's alone
//   TABCOMPUTER_DEBIAN_CACHE_MAX_MB     2048   all copies together; past it the ones used longest ago are removed
//   TABCOMPUTER_DEBIAN_FILE_MAX_MB      768    the largest file fetched. The largest one a toolchain set, a
//                                       package set or a GUI app needs is texlive-fonts-extra, 624 MB (tex-full
//                                       through apt); 11 of the 68,820 packages of trixie's main are larger
//   TABCOMPUTER_DEBIAN_FETCHES          4      upstream fetches at a time; the others wait their turn
export function debianMirrorConfig(env = process.env) {
  const upstreams = new Map([['deb.debian.org', 'https://deb.debian.org'], ['security.debian.org', 'https://security.debian.org']]);
  if (env.TABCOMPUTER_DEBIAN_MIRRORS) {
    upstreams.clear();
    for (const part of env.TABCOMPUTER_DEBIAN_MIRRORS.split(',')) {
      const i = part.indexOf('=');
      if (i > 0) upstreams.set(part.slice(0, i).trim(), part.slice(i + 1).trim().replace(/\/+$/, ''));
    }
  }
  const num = (v, d) => (String(v ?? '').trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
  return {
    upstreams,
    // Pool files a point release removed from deb.debian.org (the GUI apps pin
    // versions): fetched from snapshot.debian.org instead
    snapshot: (env.TABCOMPUTER_DEBIAN_SNAPSHOT || 'https://snapshot.debian.org/archive/debian/20260712T000000Z/').replace(/\/+$/, ''),
    cacheDir: env.TABCOMPUTER_DEBIAN_CACHE || env.TABCOMPUTER_DEB_CACHE || join(tmpdir(), 'shiro-debian'),
    indexTtl: num(env.TABCOMPUTER_DEBIAN_INDEX_TTL, 600) * 1000,
    maxBytes: num(env.TABCOMPUTER_DEBIAN_CACHE_MAX_MB, 2048) * 1024 * 1024,
    maxFileBytes: num(env.TABCOMPUTER_DEBIAN_FILE_MAX_MB, 768) * 1024 * 1024,
    fetches: Math.max(1, Math.floor(num(env.TABCOMPUTER_DEBIAN_FETCHES, 4))),
  };
}
const DEBIAN_PATH = /^\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._+~%-]+)*\/(?:dists|pool)\/[A-Za-z0-9._+~%/-]+$/;
/** Files that may wait for a fetch's turn; past it a request is told to come back */
const DEBIAN_WAITING_MAX = 256;
/** One upstream fetch may take this long */
const DEBIAN_FETCH_MS = 15 * 60_000;

export function createDebianMirror(cfg = debianMirrorConfig(), { fetchFn = (url, init) => upstreamFetch(url, init), log = console.warn, now = () => Date.now() } = {}) {
  const inflight = new Map(); // upstream URL → the one fetch every request for that file waits for
  let fetching = 0;           // upstream fetches in flight
  const waiting = [];
  let counted = null;         // the one scan of the cache directory
  let used = 0;               // bytes on disk, once counted
  let trimming = Promise.resolve();

  /** Every file under the cache directory: [{ file, size, mtimeMs }] */
  async function scan() {
    const out = [];
    const walk = async (dir) => {
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const p = join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.isFile()) { const st = await stat(p).catch(() => null); if (st) out.push({ file: p, size: st.size, mtimeMs: st.mtimeMs }); }
      }
    };
    await walk(cfg.cacheDir);
    return out;
  }
  const diskUsed = async () => {
    await (counted ??= (async () => {
      for (const f of await scan()) {
        // (a download that a server which stopped left half-written)
        if (f.file.endsWith('.tmp')) { if (now() - f.mtimeMs > 3600_000) await unlink(f.file).catch(() => {}); continue; }
        used += f.size;
      }
    })());
    return used;
  };
  /** Over the cap: the copies used longest ago go until a tenth of the cap is free. `keep` (the file just written) stays. */
  const trim = (keep) => (trimming = trimming.then(async () => {
    if (used <= cfg.maxBytes) return;
    const files = (await scan()).filter((f) => !f.file.endsWith('.tmp'));
    used = files.reduce((n, f) => n + f.size, 0);
    let removed = 0;
    for (const f of files.filter((x) => !x.file.endsWith('.lm') && x.file !== keep).sort((x, y) => x.mtimeMs - y.mtimeMs)) {
      if (used <= cfg.maxBytes * 0.9) break;
      await unlink(f.file).catch(() => {});
      await unlink(f.file + '.lm').catch(() => {});
      used -= f.size;
      removed++;
    }
    if (removed) log(`[debian-mirror] cache over ${Math.round(cfg.maxBytes / 1048576)} MB: removed the ${removed} files used longest ago`);
  }).catch((e) => log(`[debian-mirror] cache trim failed: ${e.message}`)));

  const turn = async () => { if (fetching >= cfg.fetches) await new Promise((r) => waiting.push(r)); else fetching++; };
  const done = () => { const next = waiting.shift(); if (next) next(); else fetching--; };

  /** The directory a copy goes in. A file that stands where a directory has to be (something kept under a directory's name) goes first. */
  async function makeDir(dir) {
    try { return void await mkdir(dir, { recursive: true }); } catch (e) { if (e.code !== 'ENOTDIR' && e.code !== 'EEXIST') throw e; }
    for (let p = dir; p.length > cfg.cacheDir.length; p = p.slice(0, p.lastIndexOf('/'))) {
      const st = await stat(p).catch(() => null);
      if (st && !st.isDirectory()) { await unlink(p); await unlink(p + '.lm').catch(() => {}); break; }
    }
    await mkdir(dir, { recursive: true });
  }

  /** The copy on disk, when it may be served: { status: 200, file, lastModified } */
  async function kept(cacheFile, immutable, stale = false) {
    try {
      const st = await stat(cacheFile);
      if (!st.isFile() || !(stale || immutable || now() - st.mtimeMs < cfg.indexTtl)) return null;
      // Used now: the copies used longest ago are the first removed. (An index's time is its age, so it is left alone.)
      if (immutable && now() - st.mtimeMs > 60_000) { const t = new Date(now()); await utimes(cacheFile, t, t).catch(() => {}); }
      return { status: 200, file: cacheFile, lastModified: stale ? '' : await readFile(cacheFile + '.lm', 'utf8').catch(() => '') };
    } catch { return null; }
  }

  /** `url` on disk as `cacheFile`: { status: 200, file, lastModified }, or { status, body } when there is no file to send */
  async function fetched(url, cacheFile, immutable) {
    const hit = await kept(cacheFile, immutable);
    if (hit) return hit;
    if (waiting.length >= DEBIAN_WAITING_MAX) return { status: 503, body: Buffer.from('busy: many files are being fetched; try again\n'), retryAfter: 5 };
    await turn();
    const tmp = `${cacheFile}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    const tooLarge = () => {
      log(`[debian-mirror] ${url}: larger than ${Math.round(cfg.maxFileBytes / 1048576)} MB (TABCOMPUTER_DEBIAN_FILE_MAX_MB); not fetched`);
      return { status: 502, body: Buffer.from(`upstream: the file is larger than ${Math.round(cfg.maxFileBytes / 1048576)} MB\n`) };
    };
    let fh = null;
    let upstream = true; // whether a failure now is the upstream's (else the cache's)
    try {
      // (counted before anything is written, so no file is counted twice)
      await diskUsed();
      const r = await fetchFn(url, { redirect: 'follow', signal: AbortSignal.timeout(DEBIAN_FETCH_MS) });
      if (!r.ok) { await r.body?.cancel().catch(() => {}); return { status: r.status, body: Buffer.from(`upstream: ${r.status} ${r.statusText}\n`) }; }
      if (Number(r.headers.get('content-length')) > cfg.maxFileBytes) { await r.body?.cancel().catch(() => {}); return tooLarge(); }
      // A directory's listing is no file of the archive, and kept under the directory's name it would stand in the way of the files below it
      if (/^text\/html\b/i.test(r.headers.get('content-type') || '')) { await r.body?.cancel().catch(() => {}); return { status: 404, body: Buffer.from('upstream: not a file of the archive\n') }; }
      const lastModified = r.headers.get('last-modified') || '';
      upstream = false;
      await makeDir(cacheFile.slice(0, cacheFile.lastIndexOf('/')));
      fh = await open(tmp, 'w');
      let n = 0;
      if (r.body) {
        const body = r.body[Symbol.asyncIterator]();
        for (;;) {
          upstream = true;
          const { value, done: end } = await body.next();
          upstream = false;
          if (end) break;
          n += value.length;
          if (n > cfg.maxFileBytes) { await body.return?.().catch(() => {}); return tooLarge(); }
          await fh.write(value);
        }
      }
      await fh.close();
      fh = null;
      const old = await stat(cacheFile).then((st) => st.size, () => 0);
      await writeFile(cacheFile + '.lm', lastModified);
      await rename(tmp, cacheFile);
      used += n - old;
      if (used > cfg.maxBytes) await trim(cacheFile);
      return { status: 200, file: cacheFile, lastModified };
    } catch (e) {
      if (!upstream) {
        log(`[debian-mirror] cache write failed: ${e.message}`);
        return { status: 502, body: Buffer.from('mirror: the file could not be kept on disk\n') };
      }
      // Upstream down: a stale index beats none
      return await kept(cacheFile, immutable, true) ?? { status: 502, body: Buffer.from(`upstream: ${e.message}\n`) };
    } finally {
      done();
      await fh?.close().catch(() => {});
      await unlink(tmp).catch(() => {});
    }
  }

  /** The file a request names, fetched once however many ask at the same time */
  function resolve(host, path, upstream, immutable) {
    const cacheFile = join(cfg.cacheDir, host, path);
    const key = upstream + path;
    let p = inflight.get(key);
    if (!p) {
      p = fetched(upstream + path, cacheFile, immutable).then((r) =>
        r.status === 404 && host === 'deb.debian.org' && path.startsWith('/debian/pool/')
          ? fetched(cfg.snapshot + path.slice('/debian'.length), cacheFile, true) : r,
      ).finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return p;
  }

  async function handle(req, res, rest) {
    const slash = rest.indexOf('/');
    const host = slash > 0 ? rest.slice(0, slash) : '';
    const path = slash > 0 ? rest.slice(slash) : '';
    const upstream = cfg.upstreams.get(host);
    if (!upstream || !DEBIAN_PATH.test(path) || path.includes('..') || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('not a mirrored Debian archive path\n');
    }
    const immutable = path.includes('/pool/') || path.includes('/by-hash/');
    let r, fh = null;
    // (a copy removed between the answer and its opening, when the cache was trimmed, is fetched again)
    for (let attempt = 0; attempt < 2; attempt++) {
      r = await resolve(host, path, upstream, immutable);
      if (!r.file) break;
      try { fh = await open(r.file, 'r'); break; } catch (e) { r = { status: 502, body: Buffer.from(`mirror: ${e.code || e.message}\n`) }; }
    }
    const headers = {
      'content-type': r.status === 200 ? 'application/octet-stream' : 'text/plain; charset=utf-8',
      'cache-control': r.status === 200 && immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'cross-origin-resource-policy': 'same-origin',
    };
    if (r.lastModified) headers['last-modified'] = r.lastModified;
    if (r.retryAfter) headers['retry-after'] = String(r.retryAfter);
    const ims = req.headers['if-modified-since'];
    if (r.status === 200 && ims && r.lastModified && Date.parse(ims) >= Date.parse(r.lastModified)) {
      await fh?.close().catch(() => {});
      res.writeHead(304, headers);
      return res.end();
    }
    if (!fh) {
      headers['content-length'] = r.body.length;
      res.writeHead(r.status, headers);
      return res.end(req.method === 'HEAD' ? undefined : r.body);
    }
    try { headers['content-length'] = (await fh.stat()).size; } catch (e) {
      await fh.close().catch(() => {});
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(`mirror: ${e.code || e.message}\n`);
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { await fh.close().catch(() => {}); return res.end(); }
    // (pipeline closes the file when the tab goes away part-way)
    pipeline(fh.createReadStream(), res, () => {});
  }

  return { handle, config: cfg, stats: () => ({ fetching, waiting: waiting.length, used }) };
}
const debianMirror = createDebianMirror();
const handleDebianMirror = (req, res, rest) => debianMirror.handle(req, res, rest);

// --- unkernel distro images (tabkernel, docs/TABKERNEL.md) ---
// The tabkernel profile boots unkernel's Debian image, which the kernel reads
// lazily with range requests. /unkernel/ serves it from this origin, fetched
// from unkernel's GitHub release once and kept only if it matches the
// release's distros.json (size and sha256):
//   /unkernel/TAG/distros.json      the release's list (immutable)
//   /unkernel/TAG/NAME.erofs        an image in that list, with Range (immutable)
// Not a proxy: only release tags of unkernel's shape and the images that
// distros.json names. TABCOMPUTER_UNKERNEL=0 turns it off; the newest
// TABCOMPUTER_UNKERNEL_KEEP (2) releases stay in TABCOMPUTER_UNKERNEL_CACHE.
const UNKERNEL_TAG_RE = /^v\d{1,3}\.\d{1,3}\.\d{1,4}-\d{6}-[0-9a-f]{7,12}$/;
const UNKERNEL_FILE_RE = /^[a-z0-9-]{1,32}\.erofs$/;
export function unkernelConfig(env = process.env) {
  return {
    enabled: env.TABCOMPUTER_UNKERNEL !== '0',
    upstream: (env.TABCOMPUTER_UNKERNEL_UPSTREAM || 'https://github.com/pithings/unkernel/releases/download').replace(/\/+$/, ''),
    cacheDir: env.TABCOMPUTER_UNKERNEL_CACHE || join(tmpdir(), 'tabcomputer-unkernel'),
    keep: Math.max(1, Number(env.TABCOMPUTER_UNKERNEL_KEEP || 2)),
  };
}
/** What /unkernel/REST asks for, or null. */
export function unkernelRequest(rest) {
  const [tag, file, ...more] = String(rest).split('/');
  if (more.length || !UNKERNEL_TAG_RE.test(tag || '')) return null;
  if (file === 'distros.json') return { tag, kind: 'list' };
  if (UNKERNEL_FILE_RE.test(file || '')) return { tag, kind: 'image', file };
  return null;
}
const UNKERNEL = unkernelConfig();
const unkernelInflight = new Map();
const unkernelListOk = (text) => { try { return Array.isArray(JSON.parse(text)?.distros); } catch { return false; } };

/** The image on disk, downloaded and checked once: { file, size } or { status, text }. */
async function unkernelImage(tag, name) {
  const list = await claudeCachedText(`${UNKERNEL.upstream}/${tag}/distros.json`, join(UNKERNEL.cacheDir, tag, 'distros.json'), Infinity, unkernelListOk);
  if (!list.ok) return { status: list.status, text: list.text };
  const entry = JSON.parse(list.text).distros.find((d) => d.file === name);
  if (!entry || !/^[0-9a-f]{64}$/.test(entry.sha256) || !(entry.size > 0 && entry.size <= 2 * 1024 ** 3)) return { status: 404, text: `no ${name} in ${tag}\n` };
  const file = join(UNKERNEL.cacheDir, tag, name);
  try { if ((await stat(file)).size === entry.size) return { file, size: entry.size }; } catch { /* not cached */ }
  const key = `${tag}/${name}`;
  let p = unkernelInflight.get(key);
  if (!p) {
    if (unkernelInflight.size >= 2) return { status: 503, text: 'busy: other images are downloading; try again later\n' };
    p = (async () => {
      const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}`;
      await mkdir(join(UNKERNEL.cacheDir, tag), { recursive: true });
      const fh = await open(tmp, 'w');
      try {
        const r = await upstreamFetch(`${UNKERNEL.upstream}/${tag}/${name}`, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60_000) });
        if (!r.ok || !r.body) return { status: r.status === 404 ? 404 : 502, text: `upstream: ${r.status}\n` };
        const hash = createHash('sha256');
        let n = 0;
        for await (const chunk of r.body) {
          n += chunk.length;
          if (n > entry.size) return { status: 502, text: 'upstream: larger than distros.json says\n' };
          hash.update(chunk);
          await fh.write(chunk);
        }
        const got = hash.digest('hex');
        if (n !== entry.size || got !== entry.sha256) return { status: 502, text: `upstream: sha256/size mismatch (${n} bytes, ${got})\n` };
        await fh.close();
        await rename(tmp, file);
        console.log(`[unkernel] cached ${key} (${n} bytes)`);
        unkernelPrune(tag).catch(() => {});
        return { file, size: n };
      } catch (e) {
        return { status: 502, text: `upstream: ${e.message}\n` };
      } finally {
        await fh.close().catch(() => {});
        await unlink(tmp).catch(() => {});
      }
    })().finally(() => unkernelInflight.delete(key));
    unkernelInflight.set(key, p);
  }
  return p;
}

async function unkernelPrune(current) {
  const dirs = [];
  for (const name of await readdir(UNKERNEL.cacheDir)) {
    if (!UNKERNEL_TAG_RE.test(name) || name === current) continue;
    dirs.push({ name, mtime: (await stat(join(UNKERNEL.cacheDir, name))).mtimeMs });
  }
  dirs.sort((a, b) => b.mtime - a.mtime);
  for (const d of dirs.slice(UNKERNEL.keep - 1)) await rm(join(UNKERNEL.cacheDir, d.name), { recursive: true, force: true });
}

async function handleUnkernel(req, res, rest) {
  const q = UNKERNEL.enabled ? unkernelRequest(rest) : null;
  if (!q || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found\n'); }
  if (q.kind === 'list') {
    const list = await claudeCachedText(`${UNKERNEL.upstream}/${q.tag}/distros.json`, join(UNKERNEL.cacheDir, q.tag, 'distros.json'), Infinity, unkernelListOk);
    if (!list.ok) { res.writeHead(list.status, { 'content-type': 'text/plain' }); return res.end(list.text); }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=31536000, immutable' });
    return res.end(req.method === 'HEAD' ? undefined : list.text);
  }
  const img = await unkernelImage(q.tag, q.file);
  if (!img.file) { res.writeHead(img.status, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return res.end(img.text); }
  const range = parseByteRange(req.headers.range, img.size);
  const headers = { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=31536000, immutable' };
  if (range === 'unsatisfiable') { res.writeHead(416, { ...headers, 'content-range': `bytes */${img.size}` }); return res.end(); }
  const { start, end } = range || { start: 0, end: img.size - 1 };
  res.writeHead(range ? 206 : 200, { ...headers, 'content-length': end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${img.size}` } : {}) });
  if (req.method === 'HEAD') return res.end();
  pipeline(createReadStream(img.file, { start, end }), res, () => {});
}

// --- Claude Code releases (tabcomputer#40) ---
// `claude install` fetched Anthropic's 250 MB native build from inside the
// guest, through the TCP relay and its per-IP rate limit (TABCOMPUTER_TCP_BYTES_PER_SEC,
// 4 MiB/s: ~56 s). /claude-releases/ serves the same files from this origin
// to the page's own fetch (src/commands/claude-native.ts), fetched from
// downloads.claude.ai once and kept on disk:
//   /claude-releases/latest                      the latest version (re-checked every TABCOMPUTER_CLAUDE_LATEST_TTL s, default 600)
//   /claude-releases/VERSION/manifest.json       a release's manifest (immutable)
//   /claude-releases/VERSION/PLATFORM/claude     the binary, kept only if its sha256 matches the manifest (immutable)
// Not a proxy: only these three shapes, semver versions and the platforms in
// TABCOMPUTER_CLAUDE_PLATFORMS (default linux-x64-musl, the build Blink runs)
// are served; anything else is a 404, and so is everything with
// TABCOMPUTER_CLAUDE_RELEASES=0 (the client then downloads through the relay as before).
// The newest TABCOMPUTER_CLAUDE_KEEP (3) versions stay in TABCOMPUTER_CLAUDE_CACHE, and at
// most TABCOMPUTER_CLAUDE_DOWNLOADS (2) binaries download at once (others get a 503 and
// the relay), so the disk holds at most KEEP + DOWNLOADS binaries (~250 MB each).
export const CLAUDE_KNOWN_PLATFORMS = ['linux-x64', 'linux-x64-musl', 'linux-arm64', 'linux-arm64-musl', 'darwin-x64', 'darwin-arm64', 'win32-x64', 'win32-arm64'];
const CLAUDE_VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[0-9A-Za-z]{1,32}(?:\.[0-9A-Za-z]{1,32}){0,4})?$/;
const CLAUDE_MAX_BYTES = 1024 * 1024 * 1024;

export function claudeReleasesConfig(env = process.env) {
  const platforms = (env.TABCOMPUTER_CLAUDE_PLATFORMS || 'linux-x64-musl').split(',').map((p) => p.trim()).filter((p) => CLAUDE_KNOWN_PLATFORMS.includes(p));
  return {
    enabled: env.TABCOMPUTER_CLAUDE_RELEASES !== '0',
    upstream: (env.TABCOMPUTER_CLAUDE_RELEASES_UPSTREAM || 'https://downloads.claude.ai/claude-code-releases').replace(/\/+$/, ''),
    cacheDir: env.TABCOMPUTER_CLAUDE_CACHE || join(tmpdir(), 'shiro-claude'),
    platforms,
    latestTtl: Number(env.TABCOMPUTER_CLAUDE_LATEST_TTL || 600) * 1000,
    keep: Math.max(1, Number(env.TABCOMPUTER_CLAUDE_KEEP || 3)),
    downloads: Math.max(1, Number(env.TABCOMPUTER_CLAUDE_DOWNLOADS || 2)),
  };
}

/** What /claude-releases/REST asks for, or null when it isn't one of the served shapes. */
/**
 * /claude-vm-layout/<sha256>/<VM_LAYOUT>/pack — gzip of a layout built by
 * scripts/claude-vm/pack-layout.mjs. TABCOMPUTER_CLAUDE_VM_LAYOUT is that
 * directory (<sha>/<layout>/pack.gz). No directory, or no file: 404, and the
 * page lays the release out itself.
 */
export function claudeVmLayoutFile(rest, root) {
  const m = /^([0-9a-f]{64})\/(\d+)\/pack$/.exec(rest);
  if (!m || !root) return null;
  return join(root, m[1], m[2], 'pack.gz');
}

function handleClaudeVmLayout(req, res, rest) {
  const file = claudeVmLayoutFile(rest, process.env.TABCOMPUTER_CLAUDE_VM_LAYOUT || '');
  if (!file) { res.writeHead(404); return res.end(); }
  stat(file).then((st) => {
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-encoding': 'gzip',
      'content-length': st.size,
      'cache-control': 'public, max-age=31536000, immutable',
      vary: 'accept-encoding',
    });
    if (req.method === 'HEAD') return res.end();
    pipeline(createReadStream(file), res, () => {});
  }).catch(() => { res.writeHead(404); res.end(); });
}

export function claudeReleaseRequest(rest, platforms = ['linux-x64-musl']) {
  if (rest === 'latest') return { kind: 'latest' };
  const parts = rest.split('/');
  if (!CLAUDE_VERSION_RE.test(parts[0] || '')) return null;
  if (parts.length === 2 && parts[1] === 'manifest.json') return { kind: 'manifest', version: parts[0] };
  if (parts.length === 3 && parts[2] === 'claude' && platforms.includes(parts[1])) return { kind: 'binary', version: parts[0], platform: parts[1] };
  return null;
}

const CLAUDE_RELEASES = claudeReleasesConfig();
const claudeInflight = new Map();

async function claudeCachedText(url, file, maxAgeMs, check) {
  try {
    const st = await stat(file);
    if (Date.now() - st.mtimeMs < maxAgeMs) return { ok: true, text: await readFile(file, 'utf8') };
  } catch { /* not cached */ }
  try {
    const r = await upstreamFetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return { ok: false, status: r.status === 404 ? 404 : 502, text: `upstream: ${r.status}\n` };
    const text = await r.text();
    if (!check(text)) return { ok: false, status: 502, text: 'upstream: unexpected content\n' };
    await mkdir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}`;
    await writeFile(tmp, text);
    await rename(tmp, file);
    return { ok: true, text };
  } catch (e) {
    // Upstream down: a stale copy beats none
    try { return { ok: true, text: await readFile(file, 'utf8') }; } catch {}
    return { ok: false, status: 502, text: `upstream: ${e.message}\n` };
  }
}

function claudeManifestEntry(text, platform) {
  try {
    const e = JSON.parse(text)?.platforms?.[platform];
    if (e && /^[0-9a-f]{64}$/.test(e.checksum) && Number.isInteger(e.size) && e.size > 0 && e.size <= CLAUDE_MAX_BYTES) return e;
  } catch { /* below */ }
  return null;
}

const claudeManifestOk = (text) => { try { return typeof JSON.parse(text)?.platforms === 'object'; } catch { return false; } };

/** The binary on disk, downloaded and checked once; { file, size, checksum } or { status, text }. */
async function claudeBinary(version, platform) {
  const cfg = CLAUDE_RELEASES;
  const m = await claudeCachedText(`${cfg.upstream}/${version}/manifest.json`, join(cfg.cacheDir, version, 'manifest.json'), Infinity, claudeManifestOk);
  if (!m.ok) return { status: m.status, text: m.text };
  const entry = claudeManifestEntry(m.text, platform);
  if (!entry) return { status: 404, text: `no ${platform} build in ${version}\n` };
  const file = join(cfg.cacheDir, version, platform, 'claude');
  try {
    if ((await stat(file)).size === entry.size) return { file, size: entry.size, checksum: entry.checksum };
  } catch { /* not cached */ }
  const key = `${version}/${platform}`;
  let p = claudeInflight.get(key);
  if (!p) {
    // Requests for many versions at once would each write a temp file of ~250 MB
    if (claudeInflight.size >= cfg.downloads) return { status: 503, text: 'busy: other releases are downloading; try again later\n' };
    p = (async () => {
      await mkdir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
      const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}`;
      const fh = await open(tmp, 'w');
      try {
        const r = await upstreamFetch(`${cfg.upstream}/${version}/${platform}/claude`, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60_000) });
        if (!r.ok || !r.body) return { status: r.status === 404 ? 404 : 502, text: `upstream: ${r.status}\n` };
        const hash = createHash('sha256');
        let n = 0;
        for await (const chunk of r.body) {
          n += chunk.length;
          if (n > entry.size) return { status: 502, text: 'upstream: larger than the manifest says\n' };
          hash.update(chunk);
          await fh.write(chunk);
        }
        const got = hash.digest('hex');
        if (n !== entry.size || got !== entry.checksum) return { status: 502, text: `upstream: sha256/size mismatch (${n} bytes, ${got})\n` };
        await fh.close();
        await rename(tmp, file);
        console.log(`[claude-releases] cached ${key} (${n} bytes)`);
        claudePrune().catch(() => {});
        return { file, size: n, checksum: got };
      } catch (e) {
        return { status: 502, text: `upstream: ${e.message}\n` };
      } finally {
        await fh.close().catch(() => {});
        await unlink(tmp).catch(() => {});
      }
    })().finally(() => claudeInflight.delete(key));
    claudeInflight.set(key, p);
  }
  return p;
}

/** Keep the newest CLAUDE_RELEASES.keep versions on disk */
async function claudePrune() {
  const dir = CLAUDE_RELEASES.cacheDir;
  const versions = [];
  for (const name of await readdir(dir)) {
    if (!CLAUDE_VERSION_RE.test(name)) continue;
    versions.push({ name, mtime: (await stat(join(dir, name))).mtimeMs });
  }
  versions.sort((a, b) => b.mtime - a.mtime);
  for (const v of versions.slice(CLAUDE_RELEASES.keep)) await rm(join(dir, v.name), { recursive: true, force: true });
}

/**
 * `?range=a-b` of a release binary: those bytes, exactly, content-encoded (zstd, else br,
 * else gzip, as the browser takes them). A `Range:` request can't be: Fetch sends one with
 * `Accept-Encoding: identity`. 2.1.316's ~55 MB that `claude --vm` reads are ~16 MB this way.
 * The client's slices are the same for every visitor (src/claude-vm/remote-graph.ts: the
 * file's end, then 8 MiB pieces), so each is compressed once and kept beside the binary
 * (slices/, at most CLAUDE_SLICE_KEEP of them; pruned with its version). A slice is at most
 * CLAUDE_SLICE_MAX, and at most four (the client's requests at once) are compressed at a time: beyond that it goes as it is.
 */
const CLAUDE_SLICE_MAX = 16 << 20;
const CLAUDE_SLICE_KEEP = 64;
const claudeSlicing = new Map();
async function claudeSlice(b, start, end, accept) {
  const zlib = await import('node:zlib');
  const takes = (e) => new RegExp(`(^|[\\s,])${e}(;|,|$|\\s)`).test(accept);
  const encoding = takes('zstd') && zlib.zstdCompress ? 'zstd' : takes('br') ? 'br' : takes('gzip') ? 'gzip' : null;
  if (!encoding) return { size: end - start + 1 };
  const dir = join(b.file.slice(0, b.file.lastIndexOf('/')), 'slices');
  const file = join(dir, `${start}-${end}.${encoding}`);
  try { return { file, size: (await stat(file)).size, encoding }; } catch { /* not made yet */ }
  let p = claudeSlicing.get(file);
  if (!p) {
    if (claudeSlicing.size >= 4) return { size: end - start + 1 };
    p = (async () => {
      const fh = await open(b.file, 'r');
      const data = Buffer.alloc(end - start + 1);
      try { await fh.read(data, 0, data.length, start); } finally { await fh.close(); }
      const body = await new Promise((ok, fail) => {
        const done = (e, out) => (e ? fail(e) : ok(out));
        if (encoding === 'zstd') zlib.zstdCompress(data, done);
        else if (encoding === 'br') zlib.brotliCompress(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length } }, done);
        else zlib.gzip(data, { level: 6 }, done);
      });
      try {
        await mkdir(dir, { recursive: true });
        if ((await readdir(dir)).length < CLAUDE_SLICE_KEEP) {
          const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}`;
          await writeFile(tmp, body);
          await rename(tmp, file);
        }
      } catch { /* served, not kept */ }
      return { body, size: body.length, encoding };
    })().finally(() => claudeSlicing.delete(file));
    claudeSlicing.set(file, p);
  }
  return p;
}

async function handleClaudeReleases(req, res, rest) {
  const cfg = CLAUDE_RELEASES;
  const what = cfg.enabled && (req.method === 'GET' || req.method === 'HEAD') ? claudeReleaseRequest(rest, cfg.platforms) : null;
  const fail = (status, text) => {
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end(text);
  };
  if (!what) return fail(404, 'not a served Claude Code release path\n');
  const head = req.method === 'HEAD';
  const same = { 'cross-origin-resource-policy': 'same-origin' };
  if (what.kind === 'latest' || what.kind === 'manifest') {
    const r = what.kind === 'latest'
      ? await claudeCachedText(`${cfg.upstream}/latest`, join(cfg.cacheDir, 'latest'), cfg.latestTtl, (t) => CLAUDE_VERSION_RE.test(t.trim()))
      : await claudeCachedText(`${cfg.upstream}/${what.version}/manifest.json`, join(cfg.cacheDir, what.version, 'manifest.json'), Infinity, claudeManifestOk);
    if (!r.ok) return fail(r.status, r.text);
    const body = Buffer.from(r.text);
    res.writeHead(200, {
      'content-type': what.kind === 'latest' ? 'text/plain; charset=utf-8' : 'application/json',
      'cache-control': what.kind === 'latest' ? 'no-cache' : 'public, max-age=31536000, immutable',
      'content-length': body.length, ...same,
    });
    return res.end(head ? undefined : body);
  }
  const b = await claudeBinary(what.version, what.platform);
  if (!b.file) return fail(b.status, b.text);
  const headers = {
    'content-type': 'application/octet-stream',
    'cache-control': 'public, max-age=31536000, immutable',
    etag: `"sha256-${b.checksum}"`,
    'accept-ranges': 'bytes',
    ...same,
  };
  // ?range=a-b: those bytes of the unchanged file, content-encoded for the wire (claudeSlice)
  const asked = new URL(req.url, 'http://x').searchParams.get('range');
  if (asked !== null) {
    const r = parseByteRange(`bytes=${asked}`, b.size);
    if (!r || r === 'unsatisfiable' || r.end - r.start + 1 > CLAUDE_SLICE_MAX) {
      res.writeHead(416, { ...headers, 'content-range': `bytes */${b.size}`, 'content-length': 0 });
      return res.end();
    }
    const s = await claudeSlice(b, r.start, r.end, String(req.headers['accept-encoding'] || ''));
    res.writeHead(200, {
      ...headers, vary: 'accept-encoding', 'x-tabcomputer-range': `bytes ${r.start}-${r.end}/${b.size}`,
      ...(s.encoding ? { 'content-encoding': s.encoding } : {}), 'content-length': s.size,
    });
    if (head) return res.end();
    if (s.body) return res.end(s.body);
    return createReadStream(s.file ?? b.file, s.file ? {} : { start: r.start, end: r.end }).on('error', () => res.destroy()).pipe(res);
  }
  // A byte range of the unchanged file: `claude --vm` reads only the part of
  // the binary holding Claude Code's JavaScript (~55 of 315 MB, src/claude-vm/remote-graph.ts)
  const range = parseByteRange(req.headers.range, b.size);
  if (range === 'unsatisfiable') {
    res.writeHead(416, { ...headers, 'content-range': `bytes */${b.size}`, 'content-length': 0 });
    return res.end();
  }
  if (range) {
    res.writeHead(206, { ...headers, 'content-range': `bytes ${range.start}-${range.end}/${b.size}`, 'content-length': range.end - range.start + 1 });
    if (head) return res.end();
    return createReadStream(b.file, { start: range.start, end: range.end }).on('error', () => res.destroy()).pipe(res);
  }
  res.writeHead(200, { ...headers, 'content-length': b.size });
  if (head) return res.end();
  createReadStream(b.file).on('error', () => res.destroy()).pipe(res);
}

/**
 * One `Range: bytes=…` of a file of `size` bytes: {start, end} (inclusive), null
 * for the whole file (no header, another unit, several ranges), or
 * 'unsatisfiable' (416). Forms: a-b, a-, -n (the last n bytes).
 */
export function parseByteRange(header, size) {
  const m = typeof header === 'string' ? /^\s*bytes=(\d*)-(\d*)\s*$/.exec(header) : null;
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (n === 0) return 'unsatisfiable';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (start >= size || end < start) return 'unsatisfiable';
  }
  return { start, end };
}

// --- Pyodide distribution (docs/research/PYTHON_NATIVE_WHEELS.md "Hosting") ---
// numpy, pandas and matplotlib run in Pyodide (src/pyodide-worker/). The page
// took it from cdn.jsdelivr.net: a school filter that allows only this site
// broke `import numpy`, and jsdelivr saw every tab that used it.
//   /pyodide/v<VERSION>/full/<FILE>
// serves the same files from this origin, each fetched from the upstream once
// and kept on disk. Not a proxy: only the versions in PYODIDE_DISTS (the one
// src/python/pyodide-dist.ts pins), and only the core files named there and
// the files that version's pyodide-lock.json lists. Every file is checked
// before it is kept or served: the core files and the lock against the sha256
// here, the rest against the sha256 the lock gives them.
//   TABCOMPUTER_PYODIDE=0              the route is a 404; the page then uses jsdelivr
//   TABCOMPUTER_PYODIDE_UPSTREAM       default https://cdn.jsdelivr.net/pyodide (files at <it>/v<VERSION>/full/<FILE>)
//   TABCOMPUTER_PYODIDE_CACHE          default $TMPDIR/tabcomputer-pyodide
//   TABCOMPUTER_PYODIDE_CACHE_MAX_MB   default 1024; past it a file is served without being kept
// One version's whole distribution is 462 MiB (every file of 0.29.5's lock,
// measured 2026-10-13; the largest is 73 MB); what a class uses (the
// core, numpy, pandas, matplotlib and what they need) is about 30 MB.
// JavaScript, wasm and JSON are also kept brotli-compressed (made once, in the
// background) and sent that way to a browser that accepts it; wheels and zips
// are already compressed. A file is held in memory until it is checked, so at
// most PYODIDE_DOWNLOADS are fetched at once; the others wait.
export const PYODIDE_DISTS = {
  '0.29.5': {
    'pyodide-lock.json': '14d2c2dba101277999e17135e653d8f15389ad1437f53eae213bf0c3cdff723d',
    'pyodide.mjs': '510ca14305230018f50c40fb81be673afd68080e70ce7733fcce6600dd6a1714',
    'pyodide.js': '7f832a350240263d9946a9c3c877f7bcdab6c37d6dc65f72cd3be5905dca62dd',
    'pyodide.asm.js': '356c42f69e1695397e9d8670bd3c2e678248cde76e18bdae1731e848537b47d7',
    'pyodide.asm.wasm': '54309a5a2cfd757b1f0fdbc9093c92503f7b341500110329d932487183912718',
    'python_stdlib.zip': '831fd1e535084b972f87c6a35275de3d236efd5166f5e77ce89497710635e73c',
  },
};
const PYODIDE_PATH = /^\/pyodide\/v(\d{1,3}\.\d{1,3}\.\d{1,3})\/full\/([A-Za-z0-9][A-Za-z0-9._+-]{0,199})$/;
const PYODIDE_FILE_MAX = 128 * 1024 * 1024;
const PYODIDE_DOWNLOADS = 4;
const PYODIDE_TYPES = {
  '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.wasm': 'application/wasm', '.zip': 'application/zip',
};
const PYODIDE_COMPRESSIBLE = /\.(?:mjs|js|json|wasm)$/;

/** What `/pyodide/…` asks for ({ version, file }), or null when the path is not a file of a distribution's `full/` directory. */
export function pyodideRequest(pathname) {
  const m = PYODIDE_PATH.exec(pathname);
  return m && !m[2].includes('..') ? { version: m[1], file: m[2] } : null;
}

export function pyodideMirrorConfig(env = process.env) {
  const maxMb = Number(env.TABCOMPUTER_PYODIDE_CACHE_MAX_MB || 1024);
  return {
    enabled: env.TABCOMPUTER_PYODIDE !== '0',
    upstream: (env.TABCOMPUTER_PYODIDE_UPSTREAM || 'https://cdn.jsdelivr.net/pyodide').replace(/\/+$/, ''),
    cacheDir: env.TABCOMPUTER_PYODIDE_CACHE || join(tmpdir(), 'tabcomputer-pyodide'),
    maxBytes: (Number.isFinite(maxMb) && maxMb >= 0 ? maxMb : 1024) * 1024 * 1024,
    dists: PYODIDE_DISTS,
  };
}

export function createPyodideMirror(cfg = pyodideMirrorConfig(), { fetchFn = (url, init) => upstreamFetch(url, init), log = console.log } = {}) {
  const inflight = new Map(); // "version/file" → the one fetch every first request waits for
  const lists = new Map();    // version → Promise<Map<file name, sha256>> from that version's lock
  const packing = new Set();  // files being brotli-compressed
  let counted = null;         // the one scan of the cache directory
  let used = 0;               // bytes on disk, once counted
  let fetching = 0;           // upstream fetches in flight
  const waiting = [];

  const diskUsed = async () => {
    await (counted ??= (async () => {
      for (const v of await readdir(cfg.cacheDir).catch(() => [])) {
        for (const f of await readdir(join(cfg.cacheDir, v)).catch(() => [])) used += (await stat(join(cfg.cacheDir, v, f)).catch(() => ({ size: 0 }))).size;
      }
    })());
    return used;
  };
  // A file is held in memory until it is checked: a few at a time, the rest wait their turn
  const turn = async () => { if (fetching >= PYODIDE_DOWNLOADS) await new Promise((r) => waiting.push(r)); else fetching++; };
  const done = () => { const next = waiting.shift(); if (next) next(); else fetching--; };
  const keep = async (file, data) => {
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      await mkdir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
      await writeFile(tmp, data);
      await rename(tmp, file);
      await diskUsed();
      used += data.length;
      return true;
    } catch (e) {
      await unlink(tmp).catch(() => {});
      log(`[pyodide] cache write failed: ${e.message}`);
      return false;
    }
  };

  /** The file checked and (room allowing) on disk: { file?, body?, size, sha256 } or { status, text } */
  async function fetched(version, name, sha256) {
    const file = join(cfg.cacheDir, version, name);
    try { return { file, size: (await stat(file)).size, sha256 }; } catch { /* not kept yet */ }
    const key = `${version}/${name}`;
    let p = inflight.get(key);
    if (!p) {
      p = (async () => {
        let body;
        await turn();
        try {
          const r = await fetchFn(`${cfg.upstream}/v${version}/full/${name}`, { redirect: 'follow', signal: AbortSignal.timeout(5 * 60_000) });
          if (!r.ok || !r.body) return { status: 502, text: `upstream: ${r.status}\n` };
          const parts = [];
          let n = 0;
          for await (const chunk of r.body) {
            n += chunk.length;
            if (n > PYODIDE_FILE_MAX) return { status: 502, text: 'upstream: file too large\n' };
            parts.push(chunk);
          }
          body = Buffer.concat(parts);
        } catch (e) {
          return { status: 502, text: `upstream: ${e.message}\n` };
        } finally {
          done();
        }
        const got = createHash('sha256').update(body).digest('hex');
        if (got !== sha256) {
          log(`[pyodide] ${key}: sha256 ${got}, expected ${sha256}; not served`);
          return { status: 502, text: 'upstream: sha256 mismatch\n' };
        }
        if (await diskUsed() + body.length > cfg.maxBytes) {
          log(`[pyodide] cache full (TABCOMPUTER_PYODIDE_CACHE_MAX_MB): ${key} served without being kept`);
          return { body, size: body.length, sha256 };
        }
        if (!await keep(file, body)) return { body, size: body.length, sha256 };
        log(`[pyodide] cached ${key} (${body.length} bytes)`);
        return { file, size: body.length, sha256 };
      })().finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return p;
  }

  /** The file names of a version's lock and their sha256 */
  function listOf(version) {
    let p = lists.get(version);
    if (!p) {
      p = (async () => {
        const lock = await fetched(version, 'pyodide-lock.json', cfg.dists[version]['pyodide-lock.json']);
        if (lock.status) return lock;
        const names = new Map();
        const text = lock.file ? await readFile(lock.file) : lock.body;
        for (const pkg of Object.values(JSON.parse(text.toString('utf8')).packages ?? {})) {
          if (typeof pkg?.file_name === 'string' && /^[0-9a-f]{64}$/.test(pkg.sha256 ?? '')) names.set(pkg.file_name, pkg.sha256);
        }
        return { names };
      })().catch((e) => ({ status: 502, text: `pyodide-lock.json: ${e.message}\n` }));
      lists.set(version, p);
      p.then((r) => { if (r.status) lists.delete(version); });
    }
    return p;
  }

  /** `name` of `version`: the checked file, or { status, text } (404: not a file of that distribution) */
  async function resolve(version, name) {
    const dist = cfg.dists[version];
    if (!dist) return { status: 404, text: `Pyodide ${version} is not served here\n` };
    if (Object.hasOwn(dist, name)) return fetched(version, name, dist[name]);
    const list = await listOf(version);
    if (list.status) return list;
    const sha256 = list.names.get(name);
    if (!sha256) return { status: 404, text: `not a file of Pyodide ${version}\n` };
    return fetched(version, name, sha256);
  }

  /** FILE.br beside FILE, made once; null until it exists */
  async function brotliOf(file) {
    try { return { file: file + '.br', size: (await stat(file + '.br')).size }; } catch { /* not made yet */ }
    if (!packing.has(file)) {
      packing.add(file);
      (async () => {
        const { brotliCompress, constants } = await import('node:zlib');
        const data = await readFile(file);
        const br = await new Promise((ok, fail) => brotliCompress(data, {
          params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length },
        }, (e, out) => e ? fail(e) : ok(out)));
        if (br.length < data.length && await diskUsed() + br.length <= cfg.maxBytes) await keep(file + '.br', br);
      })().catch((e) => log(`[pyodide] brotli ${file}: ${e.message}`)).finally(() => packing.delete(file));
    }
    return null;
  }

  /** Answer `req` for what pyodideRequest() found. `extra`: the headers this host's scripts carry (isolation, a guest's policy). */
  async function handle(req, res, what, extra = {}) {
    const cors = { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' };
    const fail = (status, text, more = {}) => {
      res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...cors, ...more });
      res.end(text);
    };
    if (!cfg.enabled || !what) return fail(404, 'Pyodide is not served here\n');
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'GET or HEAD only\n', { allow: 'GET, HEAD' });
    const r = await resolve(what.version, what.file);
    if (r.status) return fail(r.status, r.text);
    const ext = extname(what.file);
    const headers = {
      'content-type': PYODIDE_TYPES[ext] || 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
      etag: `"sha256-${r.sha256}"`,
      ...cors,
      ...(ext === '.js' || ext === '.mjs' ? extra : {}),
    };
    let send = r.file ? { file: r.file, size: r.size } : { body: r.body, size: r.size };
    if (PYODIDE_COMPRESSIBLE.test(what.file)) {
      headers.vary = 'accept-encoding';
      const br = r.file ? await brotliOf(r.file) : null;
      if (br && /\bbr\b/.test(String(req.headers['accept-encoding'] || ''))) {
        send = br;
        headers['content-encoding'] = 'br';
      }
    }
    headers['content-length'] = send.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    if (send.file) return createReadStream(send.file).on('error', () => res.destroy()).pipe(res);
    res.end(send.body);
  }

  return { handle, resolve, config: cfg };
}
const pyodideMirror = createPyodideMirror();

// --- WebRTC signaling ---
const OFFER_TTL = 5 * 60 * 1000; // 5 minutes

// --- Remote relay: `remote start` over HTTPS when WebRTC can't connect ---
// A peer that can't do UDP (a cloud container behind an HTTPS proxy) answers an
// offer with {type: 'relay'} instead of SDP; then the tab and the peer exchange
// the same JSON messages through a mailbox here, by long-polling. The tab names
// the mailbox (a random id) in its offer; message bodies are AES-GCM sealed
// with a key derived from the secret part of the remote code, which this
// server is never given (src/remote-relay.ts), so it only queues opaque strings.
//
//   POST /relay/:id/send?as=tab|peer   {msgs: [string]}  → queued for the other side
//   GET  /relay/:id/recv?as=tab|peer&wait=MS            → {msgs, peerSeenMs}
export const RELAY_LIMITS = {
  mailboxes: 500, idleMs: 5 * 60 * 1000, maxWaitMs: 25_000,
  queueMsgs: 4000, queueBytes: 16 * 1024 * 1024, bodyBytes: 4 * 1024 * 1024,
};

export function createRemoteRelay(limits = RELAY_LIMITS) {
  const boxes = new Map(); // id -> { tab: Side, peer: Side, touched }
  const side = () => ({ queue: [], bytes: 0, waiter: null, seen: 0 });
  const prune = () => {
    const now = Date.now();
    for (const [id, box] of boxes) if (now - box.touched > limits.idleMs) { close(box); boxes.delete(id); }
  };
  const close = (box) => { for (const s of [box.tab, box.peer]) if (s.waiter) s.waiter(true); };
  const timer = setInterval(prune, 60_000);
  timer.unref?.();

  /** The tab's offer names its mailbox; unknown ids are refused. */
  function open(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) return false;
    if (!boxes.has(id)) {
      if (boxes.size >= limits.mailboxes) prune();
      if (boxes.size >= limits.mailboxes) return false;
      boxes.set(id, { tab: side(), peer: side(), touched: Date.now() });
    }
    boxes.get(id).touched = Date.now();
    return true;
  }

  function deliver(to, msgs) {
    for (const m of msgs) {
      if (to.queue.length >= limits.queueMsgs || to.bytes + m.length > limits.queueBytes) return false;
      to.queue.push(m);
      to.bytes += m.length;
    }
    if (to.waiter) to.waiter(false);
    return true;
  }

  async function handle(req, res, pathname, cors = {}) {
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors }); res.end(JSON.stringify(body)); };
    const m = pathname.match(/^\/relay\/([a-f0-9]{32})\/(send|recv)$/);
    const url = new URL(req.url, 'http://localhost');
    const as = url.searchParams.get('as');
    if (!m || (as !== 'tab' && as !== 'peer')) return json(404, { error: 'Unknown relay endpoint' });
    const box = boxes.get(m[1]);
    if (!box) return json(404, { error: 'No such mailbox' });
    box.touched = Date.now();
    const me = box[as], other = box[as === 'tab' ? 'peer' : 'tab'];
    me.seen = Date.now();
    // A side waiting in a long-poll is present now
    const peerSeenMs = () => (other.waiter ? 0 : other.seen ? Date.now() - other.seen : null);

    if (m[2] === 'send' && req.method === 'POST') {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limits.bodyBytes) return json(413, { error: 'Too large' });
        chunks.push(chunk);
      }
      let msgs;
      try { msgs = JSON.parse(Buffer.concat(chunks).toString()).msgs; } catch { return json(400, { error: 'Bad JSON' }); }
      if (!Array.isArray(msgs) || !msgs.every((x) => typeof x === 'string')) return json(400, { error: 'msgs must be strings' });
      if (!deliver(other, msgs)) return json(429, { error: 'Mailbox full' });
      return json(200, { ok: true, peerSeenMs: peerSeenMs() });
    }

    if (m[2] === 'recv' && req.method === 'GET') {
      const wait = Math.max(0, Math.min(Number(url.searchParams.get('wait')) || 0, limits.maxWaitMs));
      if (!me.queue.length && wait > 0) {
        // One long-poll per side: a newer one replaces the older (it gets [])
        if (me.waiter) me.waiter(false);
        let closed = false;
        await new Promise((resolve) => {
          const t = setTimeout(done, wait);
          function done(gone = false) { clearTimeout(t); closed = gone; if (me.waiter === done) me.waiter = null; resolve(); }
          me.waiter = done;
          res.on('close', () => done());
        });
        if (closed) return json(410, { error: 'Mailbox closed' });
        if (res.destroyed) return;
      }
      const msgs = me.queue.splice(0);
      me.bytes = 0;
      me.seen = Date.now();
      return json(200, { msgs, peerSeenMs: peerSeenMs() });
    }
    return json(405, { error: 'Method not allowed' });
  }

  return { open, handle, boxes, stop: () => { clearInterval(timer); for (const b of boxes.values()) close(b); boxes.clear(); } };
}
const remoteRelay = createRemoteRelay();

// --- Remote signaling (`remote start`), protocol 3 ---
// A remote code is `<id>#<secret>`. This server is given the id only: it is the
// key offers are kept under and the last segment of /offer/:id and /answer/:id.
// The offer and the answer arrive AES-GCM sealed with a key derived from the
// secret (src/remote-relay.ts), so nothing here can read the session, and
// nothing that reaches this handler is a value its key can be derived from.
// Before protocol 3 the whole code was posted here (and logged), and the code
// was the key. Such requests are refused with 426 and never logged: an old tab
// or an old shiro-mcp gets an error, not a session this server could read.
//
//   POST /offer            {v: 3, id, sealed, relay?: {id}}  → {ok, v: 3}
//   GET  /offer/:id?v=3    → {v: 3, sealed, relay?: {id}}
//   POST /answer/:id       {v: 3, sealed}                    → {ok, v: 3}
//   GET  /answer/:id       → {v: 3, sealed} | {waiting} | {expired}
export const SIGNAL_PROTOCOL = 3;
const SIGNAL_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+){1,5}$/;
const SIGNAL_UPGRADE = 'This server takes remote protocol 3 only: a remote code is now words#letters and its secret part is never sent here. Reload the tab and run `remote start` again; update shiro-mcp (git pull, npm run build).';

export function createSignaling({ relay = null, log = console.log, ttlMs = OFFER_TTL, maxBody = 512 * 1024, maxOffers = 5000 } = {}) {
  const offers = new Map(); // id -> { sealed, relay, answer, created }
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [id, entry] of offers) if (now - entry.created > ttlMs) offers.delete(id);
  }, 60_000);
  timer.unref?.();
  const validId = (id) => typeof id === 'string' && id.length <= 80 && SIGNAL_ID_RE.test(id);

  async function readJson(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBody) return undefined;
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { return null; }
  }

  async function handle(req, res, pathname, cors = {}) {
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors }); res.end(JSON.stringify(body)); };
    // What an older client sends carried (or was) its key: answer, and log nothing of it
    const upgrade = () => json(426, { error: 'upgrade_required', protocol: SIGNAL_PROTOCOL, message: SIGNAL_UPGRADE });
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const url = new URL(req.url, 'http://localhost');

    if (pathname === '/offer' && req.method === 'POST') {
      const data = await readJson(req);
      if (data === undefined) return json(413, { error: 'Too large' });
      if (!data || typeof data !== 'object') return json(400, { error: 'Bad JSON' });
      if (data.v !== SIGNAL_PROTOCOL || 'code' in data || 'offer' in data) return upgrade();
      if (!validId(data.id) || typeof data.sealed !== 'string' || !data.sealed) return json(400, { error: 'Missing id or sealed offer' });
      if (!offers.has(data.id) && offers.size >= maxOffers) return json(503, { error: 'Too many offers' });
      log(`[signal] offer registered: ${data.id} (${offers.has(data.id) ? 'refresh' : 'new'})`);
      // A tab that can relay names its mailbox; open it now so the peer can use it
      const box = data.relay && relay && relay.open(data.relay.id) ? { id: data.relay.id } : null;
      offers.set(data.id, { sealed: data.sealed, relay: box, answer: null, created: Date.now() });
      return json(200, { ok: true, v: SIGNAL_PROTOCOL });
    }

    const offerMatch = pathname.match(/^\/offer\/([^/]+)$/);
    if (offerMatch && req.method === 'GET') {
      // A peer from before protocol 3 doesn't say v=3 (and its old code was the key: not logged)
      if (url.searchParams.get('v') !== String(SIGNAL_PROTOCOL)) return upgrade();
      const entry = validId(offerMatch[1]) ? offers.get(offerMatch[1]) : null;
      if (!entry) {
        log(`[signal] offer lookup miss (${offers.size} registered)`);
        return json(404, { error: 'Not found' });
      }
      return json(200, { v: SIGNAL_PROTOCOL, sealed: entry.sealed, ...(entry.relay ? { relay: entry.relay } : {}) });
    }

    const answerMatch = pathname.match(/^\/answer\/([^/]+)$/);
    if (answerMatch && req.method === 'POST') {
      const data = await readJson(req);
      if (data === undefined) return json(413, { error: 'Too large' });
      if (!data || typeof data !== 'object') return json(400, { error: 'Bad JSON' });
      if (data.v !== SIGNAL_PROTOCOL || 'answer' in data) return upgrade();
      const entry = validId(answerMatch[1]) ? offers.get(answerMatch[1]) : null;
      if (!entry) return json(404, { error: 'Not found' });
      if (typeof data.sealed !== 'string' || !data.sealed) return json(400, { error: 'Missing sealed answer' });
      entry.answer = data.sealed;
      return json(200, { ok: true, v: SIGNAL_PROTOCOL });
    }
    if (answerMatch && req.method === 'GET') {
      const entry = validId(answerMatch[1]) ? offers.get(answerMatch[1]) : null;
      // (an old tab polling with its old code lands here too: its offer was refused, so "expired")
      if (!entry) return json(200, { expired: true });
      if (entry.answer) return json(200, { v: SIGNAL_PROTOCOL, sealed: entry.answer });
      return json(200, { waiting: true });
    }

    return json(404, { error: 'Unknown signaling endpoint' });
  }

  return { handle, offers, stop: () => { clearInterval(timer); offers.clear(); } };
}
const signaling = createSignaling({ relay: remoteRelay });

// --- Git CORS proxy (for isomorphic-git clone) ---
/**
 * Why the git proxy won't fetch `url`, or '' if it may: only http(s) on the
 * default ports, and only hosts whose every address is public (not loopback,
 * private, link-local or cloud metadata; same list as the TCP relay).
 */
export async function gitProxyRefusal(url, lookup = (host) => dns.lookup(host, { all: true, verbatim: true })) {
  let u;
  try { u = new URL(url); } catch { return 'bad url'; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'only http(s)';
  if (u.port && u.port !== '80' && u.port !== '443') return 'port not allowed';
  const host = u.hostname.replace(/^\[|\]$/g, '');
  let addrs;
  try { addrs = net.isIP(host) ? [{ address: host }] : await lookup(host); } catch { return 'host not found'; }
  if (!addrs.length || addrs.some((a) => isBlockedAddress(a.address))) return 'address not allowed';
  return '';
}

async function handleGitProxy(req, res, targetUrl) {
  const origin = req.headers['origin'];
  const cors = corsHeaders(origin, req.headers['access-control-request-headers']);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }

  // Collect body
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);

  // Forward headers (strip browser-specific ones)
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (!SKIP_REQUEST_HEADERS.has(k.toLowerCase())) headers[k] = v;
  }

  try {
    // Redirects are followed here, each hop re-checked, so a public URL can't
    // bounce the server to a private one.
    let url = targetUrl;
    let upstream;
    for (let hop = 0; ; hop++) {
      const refusal = await gitProxyRefusal(url);
      if (refusal) {
        res.writeHead(403, { 'content-type': 'application/json', ...cors });
        return res.end(JSON.stringify({ error: refusal }));
      }
      headers['host'] = new URL(url).host;
      upstream = await fetch(url, {
        method: req.method,
        headers,
        body: body.length ? body : undefined,
        duplex: 'half',
        redirect: 'manual',
      });
      const next = upstream.headers.get('location');
      if (upstream.status < 300 || upstream.status > 399 || !next || hop >= 5) break;
      url = new URL(next, url).href;
    }

    const respHeaders = { ...cors };
    for (const [k, v] of upstream.headers) {
      if (!SKIP_GIT_RESPONSE_HEADERS.has(k.toLowerCase())) respHeaders[k] = v;
    }

    res.writeHead(upstream.status, respHeaders);
    if (upstream.body) {
      const reader = upstream.body.getReader();
      const pump = async () => {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
        res.end();
      };
      pump().catch(() => res.end());
    } else {
      res.end();
    }
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json', ...cors });
    console.warn('[git-proxy]', targetUrl, err.message, err.cause || '');
    res.end(JSON.stringify({ error: err.message, cause: err.cause ? [err.cause.code, err.cause.message].filter(Boolean).join(': ') || String(err.cause) : undefined }));
  }
}

// --- Seed sharing ---
// `seed share` uploads a snapshot of a tab's files; anyone with the link can
// download it. Off unless TABCOMPUTER_SEED_SHARE=1: with it on, this server
// stores what people upload (SEED_DIR), which is a decision for whoever runs
// it. The routes are matched before the /api/ proxy, which used to answer
// /api/seed itself ("Unknown API target: seed"), so sharing never worked here.
//   GET  /api/seed       → {enabled, maxBytes, keepDays}
//   POST /api/seed       → {id, url}        (the gzipped snapshot)
//   GET  /api/seed/:id   → the snapshot
const SEED_SHARE = process.env.TABCOMPUTER_SEED_SHARE === '1';
const SEED_KEEP_DAYS = 60;
const SEED_DIR = process.env.SEED_DIR || '/opt/tabcomputer/seeds';
const SEED_MAX_SIZE = 512 * 1024; // 512KB max per seed (gzipped)
// Uploads one address may make in a month (TABCOMPUTER_SEED_RATE)
const SEED_RATE_LIMIT = Number(process.env.TABCOMPUTER_SEED_RATE) > 0 ? Math.floor(Number(process.env.TABCOMPUTER_SEED_RATE)) : 200;

// In-memory rate limit tracker: ip -> { count, resetAt }
const seedRates = new Map();

// Ensure seed directory exists
if (SEED_SHARE) mkdir(SEED_DIR, { recursive: true }).catch(() => {});

async function handleSeed(req, res, pathname) {
  const cors = corsHeaders(req.headers['origin'], req.headers['access-control-request-headers']);
  const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors }); res.end(JSON.stringify(body)); };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (pathname === '/api/seed' && req.method === 'GET') return json(200, { enabled: SEED_SHARE, maxBytes: SEED_MAX_SIZE, keepDays: SEED_KEEP_DAYS });
  if (!SEED_SHARE) return json(404, { error: 'Seed sharing is off on this server' });
  if (pathname === '/api/seed' && req.method === 'POST') return handleSeedUpload(req, res);
  const m = pathname.match(/^\/api\/seed\/([a-z0-9]{4,16})$/);
  if (m && req.method === 'GET') return handleSeedDownload(req, res, m[1]);
  return json(404, { error: 'Unknown seed endpoint' });
}

function checkSeedRateLimit(ip) {
  const now = Date.now();
  // (what is remembered stays small: a month that is over is forgotten)
  if (seedRates.size > 10_000) for (const [k, e] of seedRates) if (now > e.resetAt) seedRates.delete(k);
  let entry = seedRates.get(ip);
  if (!entry || now > entry.resetAt) {
    // Reset monthly
    entry = { count: 0, resetAt: now + 30 * 24 * 60 * 60 * 1000 };
    seedRates.set(ip, entry);
  }
  if (entry.count >= SEED_RATE_LIMIT) return false;
  entry.count++;
  return true;
}

async function handleSeedUpload(req, res) {
  const origin = req.headers['origin'];
  const cors = corsHeaders(origin, req.headers['access-control-request-headers']);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }

  // The address the proxy in front appended, as the layer limits read it (requestAddress): the
  // entries before it are whatever the client sent, and counting those let one client count as many
  const ip = requestAddress(req, process.env.TABCOMPUTER_TRUST_PROXY || 'loopback');
  if (!checkSeedRateLimit(ip)) {
    res.writeHead(429, { 'content-type': 'application/json', ...cors });
    return res.end(JSON.stringify({ error: `Rate limit exceeded (${SEED_RATE_LIMIT}/month)` }));
  }

  // Collect body (already gzipped from client)
  const chunks = [];
  let totalSize = 0;
  for await (const chunk of req) {
    totalSize += chunk.length;
    if (totalSize > SEED_MAX_SIZE) {
      res.writeHead(413, { 'content-type': 'application/json', ...cors });
      return res.end(JSON.stringify({ error: 'Seed too large (max 512KB)' }));
    }
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);

  // The id is all that guards a seed: 16 base36 characters (about 82 random bits).
  // (Buffer has no 'base36' encoding: the old line threw, and took the server down.)
  const id = BigInt('0x' + randomBytes(11).toString('hex')).toString(36).padStart(16, '0').slice(-16);
  const meta = JSON.stringify({ created: Date.now(), lastVisited: Date.now(), ip, size: body.length });

  try {
    await writeFile(join(SEED_DIR, `${id}.gz`), body);
    await writeFile(join(SEED_DIR, `${id}.meta`), meta);
    console.log(`[seed] Created ${id} (${body.length} bytes) from ${ip}`);
    res.writeHead(200, { 'content-type': 'application/json', ...cors });
    res.end(JSON.stringify({ id, url: `/s/${id}` }));
  } catch (err) {
    console.error('[seed] Write error:', err.message);
    res.writeHead(500, { 'content-type': 'application/json', ...cors });
    res.end(JSON.stringify({ error: 'Failed to save seed' }));
  }
}

async function handleSeedDownload(req, res, id) {
  const origin = req.headers['origin'];
  const cors = corsHeaders(origin, req.headers['access-control-request-headers']);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }

  try {
    const data = await readFile(join(SEED_DIR, `${id}.gz`));
    // Update lastVisited
    try {
      const metaPath = join(SEED_DIR, `${id}.meta`);
      const meta = JSON.parse(await readFile(metaPath, 'utf-8'));
      meta.lastVisited = Date.now();
      await writeFile(metaPath, JSON.stringify(meta));
    } catch {}
    res.writeHead(200, { 'content-type': 'application/octet-stream', ...cors });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'application/json', ...cors });
    res.end(JSON.stringify({ error: 'Seed not found' }));
  }
}

// Lazy cleanup: delete seeds not visited in 60 days (runs every 6 hours)
setInterval(async () => {
  try {
    const files = await readdir(SEED_DIR);
    const cutoff = Date.now() - SEED_KEEP_DAYS * 24 * 60 * 60 * 1000;
    for (const file of files) {
      if (!file.endsWith('.meta')) continue;
      try {
        const meta = JSON.parse(await readFile(join(SEED_DIR, file), 'utf-8'));
        if (meta.lastVisited < cutoff) {
          const id = file.replace('.meta', '');
          await unlink(join(SEED_DIR, `${id}.gz`)).catch(() => {});
          await unlink(join(SEED_DIR, `${id}.meta`)).catch(() => {});
          console.log(`[seed] Cleaned up expired seed: ${id}`);
        }
      } catch {}
    }
  } catch {}
}, 6 * 60 * 60 * 1000).unref();

// --- TCP relay (kernel sockets) ---
// One WebSocket per TCP connection at /tcp. Opt-in with TABCOMPUTER_TCP_RELAY=1.
// Protocol (docs/NETWORKING.md): the first frame is text JSON, either
//   {"op":"connect","host":"example.com","port":443}  → {"op":"connected",...} | {"op":"error",...}
//   {"op":"resolve","host":"example.com"}             → {"op":"resolved","addresses":[...]} | {"op":"error",...}
// After "connected", binary frames are the byte stream in both directions and
// text frames are control: client {"op":"shutdown"} (SHUT_WR), {"op":"ack","n":N}
// (bytes consumed, opens the flow-control window); server {"op":"eof"} (peer
// sent FIN) and {"op":"error","code":"E..."}.
//
// Security model: the egress policy is the boundary. Every address a host
// resolves to is checked against the blocked ranges below, the relay connects
// to the checked IP literal (never re-resolving, so DNS rebinding can't swap in
// a private address between check and connect), and only allow-listed ports
// are reachable. On top of that: Origin allow-list, a short-lived HMAC token
// bound to the client IP (issued by POST /tcp/token), per-IP and global
// connection caps, per-IP connect rate, per-IP bandwidth and hourly byte
// budget, per-connection byte cap, handshake/connect/idle/lifetime timeouts,
// and logs that record endpoints and byte counts but never payloads.

const TCP_BLOCKED_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
// Mapped/translated forms (::ffff:0:0/96, NAT64, 6to4, Teredo) embed IPv4
// addresses, so they are blocked outright rather than decoded.
const TCP_BLOCKED_V6 = [
  ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64],
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10],
  ['fec0::', 10], ['ff00::', 8],
];
// Separate lists per family: node's BlockList matches an IPv4 address against
// the IPv6 subnet ::ffff:0:0/96, so one shared list blocked every IPv4 address.
const tcpBuiltinBlockV4 = new net.BlockList();
const tcpBuiltinBlockV6 = new net.BlockList();
for (const [a, p] of TCP_BLOCKED_V4) tcpBuiltinBlockV4.addSubnet(a, p, 'ipv4');
for (const [a, p] of TCP_BLOCKED_V6) tcpBuiltinBlockV6.addSubnet(a, p, 'ipv6');

function cidrBlockList(cidrs) {
  const list = new net.BlockList();
  for (const c of cidrs || []) {
    const [addr, bits] = String(c).trim().split('/');
    const family = net.isIP(addr);
    if (!family) continue;
    const type = family === 6 ? 'ipv6' : 'ipv4';
    list.addSubnet(addr, bits === undefined ? (family === 6 ? 128 : 32) : Number(bits), type);
  }
  return list;
}

/** True if the relay must not connect to `ip` (private, loopback, link-local, metadata, ...). */
export function isBlockedAddress(ip, { allow, deny } = {}) {
  const family = net.isIP(ip);
  if (!family) return true;
  const type = family === 6 ? 'ipv6' : 'ipv4';
  if (allow && allow.check(ip, type)) return false;
  if (deny && deny.check(ip, type)) return true;
  return (family === 6 ? tcpBuiltinBlockV6 : tcpBuiltinBlockV4).check(ip, type);
}

const envList = (v) => (v ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : null);
const envInt = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

// 22 (ssh, git over ssh), 80/443 (http/https, the bulk of guest traffic), 9418
// (git://). SMTP and database ports stay closed by default: an open relay to
// 25 is a spam cannon, and nobody should reach a database through a browser.
export const TCP_DEFAULT_PORTS = [22, 80, 443, 9418];

export function tcpRelayConfigFromEnv(env = process.env) {
  return {
    enabled: env.TABCOMPUTER_TCP_RELAY === '1',
    allowedOrigins: envList(env.TABCOMPUTER_TCP_ORIGINS) || ['https://shiro.computer', 'https://*.shiro.computer'],
    ports: (envList(env.TABCOMPUTER_TCP_PORTS) || TCP_DEFAULT_PORTS).map(Number).filter((p) => p > 0 && p < 65536),
    allowCidrs: envList(env.TABCOMPUTER_TCP_ALLOW_CIDRS) || [],
    denyCidrs: envList(env.TABCOMPUTER_TCP_DENY_CIDRS) || [],
    secret: env.TABCOMPUTER_TCP_SECRET || '',
    // Token requests need a GitHub sign-in (Authorization: Bearer <github token>); docs/DESKTOP.md
    requireSignin: env.TABCOMPUTER_TCP_REQUIRE_SIGNIN === '1',
    trustProxy: env.TABCOMPUTER_TRUST_PROXY || 'loopback', // 'loopback' | 'always' | 'never'
    tokenTtlMs: envInt(env.TABCOMPUTER_TCP_TOKEN_TTL_MS, 10 * 60_000),
    // Tie each token to the IP that fetched it. Clients whose outgoing IP changes per
    // connection (proxy pools, iCloud Private Relay, dual-stack) fail with it on.
    tokenBindIp: env.TABCOMPUTER_TCP_TOKEN_BIND_IP !== '0',
    maxConns: envInt(env.TABCOMPUTER_TCP_MAX_CONNS, 512),
    maxConnsPerIp: envInt(env.TABCOMPUTER_TCP_MAX_CONNS_PER_IP, 64),
    connectsPerMinute: envInt(env.TABCOMPUTER_TCP_CONNECTS_PER_MIN, 300),
    bytesPerSecPerIp: envInt(env.TABCOMPUTER_TCP_BYTES_PER_SEC, 4 * 1024 * 1024),
    byteBurstPerIp: envInt(env.TABCOMPUTER_TCP_BYTE_BURST, 16 * 1024 * 1024),
    maxBytesPerIpPerHour: envInt(env.TABCOMPUTER_TCP_BYTES_PER_HOUR, 4 * 1024 ** 3),
    maxBytesPerConn: envInt(env.TABCOMPUTER_TCP_MAX_BYTES_PER_CONN, 1024 ** 3),
    handshakeTimeoutMs: envInt(env.TABCOMPUTER_TCP_HANDSHAKE_TIMEOUT_MS, 10_000),
    connectTimeoutMs: envInt(env.TABCOMPUTER_TCP_CONNECT_TIMEOUT_MS, 15_000),
    idleTimeoutMs: envInt(env.TABCOMPUTER_TCP_IDLE_TIMEOUT_MS, 5 * 60_000),
    maxLifetimeMs: envInt(env.TABCOMPUTER_TCP_MAX_LIFETIME_MS, 4 * 60 * 60_000),
    window: envInt(env.TABCOMPUTER_TCP_WINDOW, 512 * 1024),
    // http://host:port of an HTTP CONNECT proxy to dial through (egress that only allows proxied traffic)
    upstreamProxy: env.TABCOMPUTER_TCP_UPSTREAM_PROXY || '',
  };
}

function originAllowed(origin, allowed) {
  if (!origin) return false;
  for (const pat of allowed) {
    if (pat === '*' || pat === origin) return true;
    const star = pat.indexOf('://*.');
    if (star !== -1) {
      const scheme = pat.slice(0, star + 3);
      const suffix = pat.slice(star + 4); // ".example.com"
      if (origin.startsWith(scheme) && origin.endsWith(suffix) && !origin.slice(scheme.length, -suffix.length).includes('/')) return true;
    }
  }
  return false;
}

function rejectUpgrade(socket, status, text) {
  try {
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${text.length}\r\n\r\n${text}`);
  } catch { /* socket already gone */ }
  socket.destroy();
}

const HOSTNAME_RE = /^(?=.{1,253}$)[a-zA-Z0-9_]([a-zA-Z0-9_-]{0,62})(\.[a-zA-Z0-9_]([a-zA-Z0-9_-]{0,62}))*\.?$/;

/**
 * Create the relay. Returns { handleUpgrade(req, socket, head), handleToken(req, res), close(), stats() }.
 * `lookup(host)` → [{address, family}] can be injected (tests); defaults to dns.lookup(all).
 */
/** GitHub login for a token, or null (cached 10 min per token hash, both ways). */
function githubSigninVerifier(fetchImpl = globalThis.fetch) {
  const cache = new Map();
  return async (token) => {
    const key = createHash('sha256').update(token).digest('base64url');
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.login;
    let login = null;
    try {
      const r = await fetchImpl('https://api.github.com/user', { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'shiro-relay' } });
      if (r.ok) login = (await r.json())?.login || null;
    } catch { return null; } // GitHub unreachable: don't cache
    if (cache.size > 10000) cache.clear();
    cache.set(key, { login, until: Date.now() + 10 * 60_000 });
    return login;
  };
}

export function createTcpRelay(config, { lookup, log = console.log, verifySignin } = {}) {
  const cfg = { ...tcpRelayConfigFromEnv({}), ...config };
  const secret = cfg.secret || randomBytes(32).toString('hex');
  const allow = cidrBlockList(cfg.allowCidrs);
  const deny = cidrBlockList(cfg.denyCidrs);
  const ports = new Set(cfg.ports);
  const resolve = lookup || ((host) => dns.lookup(host, { all: true, verbatim: true }));
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024, perMessageDeflate: false });
  const perIp = new Map(); // ip -> { conns, connTokens, connAt, byteTokens, byteAt, hourBytes, hourAt }
  const live = new Set();
  let total = 0;
  let nextId = 1;

  const ipState = (ip) => {
    let st = perIp.get(ip);
    if (!st) {
      const now = Date.now();
      st = { conns: 0, connTokens: cfg.connectsPerMinute, connAt: now, byteTokens: cfg.byteBurstPerIp, byteAt: now, hourBytes: 0, hourAt: now };
      perIp.set(ip, st);
    }
    return st;
  };
  const refill = (st, now = Date.now()) => {
    st.connTokens = Math.min(cfg.connectsPerMinute, st.connTokens + ((now - st.connAt) / 60_000) * cfg.connectsPerMinute);
    st.connAt = now;
    st.byteTokens = Math.min(cfg.byteBurstPerIp, st.byteTokens + ((now - st.byteAt) / 1000) * cfg.bytesPerSecPerIp);
    st.byteAt = now;
    if (now - st.hourAt >= 3_600_000) { st.hourBytes = 0; st.hourAt = now; }
  };
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [ip, st] of perIp) {
      refill(st, now);
      if (st.conns === 0 && st.connTokens >= cfg.connectsPerMinute && st.byteTokens >= cfg.byteBurstPerIp && st.hourBytes === 0) perIp.delete(ip);
    }
  }, 60_000);
  sweep.unref?.();

  const clientIp = (req) => {
    const peer = req.socket.remoteAddress || '';
    const loop = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
    if (cfg.trustProxy === 'always' || (cfg.trustProxy === 'loopback' && loop)) {
      const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (xff.length) return xff[xff.length - 1];
    }
    return peer;
  };

  const verify = verifySignin || githubSigninVerifier();
  const sign = (exp, ip) => createHmac('sha256', secret).update(`shiro-tcp.${exp}.${cfg.tokenBindIp ? ip : '*'}`).digest('base64url');
  const issueToken = (ip, ttlMs = cfg.tokenTtlMs) => {
    const exp = Date.now() + ttlMs;
    return { token: `${exp}.${sign(exp, ip)}`, expires: exp };
  };
  const tokenValid = (token, ip) => {
    const m = /^(\d{10,16})\.([A-Za-z0-9_-]{43})$/.exec(String(token || ''));
    if (!m || Number(m[1]) < Date.now()) return false;
    const want = Buffer.from(sign(m[1], ip));
    const got = Buffer.from(m[2]);
    return want.length === got.length && timingSafeEqual(want, got);
  };

  /** POST /tcp/token from an allowed Origin → { token, expires }, bound to the caller's IP unless tokenBindIp is off. */
  // ?use=wisp: a token for /wisp, whose client reconnects with the URL it was given
  const ttlFor = (req) => (new URL(req.url, 'http://localhost').searchParams.get('use') === 'wisp' ? WISP_TOKEN_TTL_MS : cfg.tokenTtlMs);
  function handleToken(req, res) {
    const origin = req.headers['origin'];
    const ok = originAllowed(origin, cfg.allowedOrigins);
    const headers = ok ? { 'access-control-allow-origin': origin, 'vary': 'Origin', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization' } : {};
    if (req.method === 'OPTIONS') { res.writeHead(ok ? 204 : 403, headers); return res.end(); }
    if (req.method !== 'POST' || !ok) {
      res.writeHead(403, { 'content-type': 'text/plain', ...headers });
      return res.end('Forbidden');
    }
    if (cfg.requireSignin) {
      const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers['authorization'] || ''));
      (m ? verify(m[1]) : Promise.resolve(null)).then((login) => {
        if (!login) {
          res.writeHead(401, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
          return res.end(JSON.stringify({ error: 'signin_required', provider: 'github' }));
        }
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
        res.end(JSON.stringify(issueToken(clientIp(req), ttlFor(req))));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(issueToken(clientIp(req), ttlFor(req))));
  }

  function handleUpgrade(req, socket, head) {
    const url = new URL(req.url, 'http://localhost');
    const ip = clientIp(req);
    if (!originAllowed(req.headers['origin'], cfg.allowedOrigins)) {
      log(`[tcp] refused ${ip}: origin ${req.headers['origin'] || '(none)'}`);
      return rejectUpgrade(socket, 403, 'Forbidden');
    }
    if (!tokenValid(url.searchParams.get('t'), ip)) {
      log(`[tcp] refused ${ip}: bad or expired token`);
      return rejectUpgrade(socket, 401, 'Unauthorized');
    }
    const st = ipState(ip);
    refill(st);
    if (total >= cfg.maxConns) return rejectUpgrade(socket, 503, 'Relay busy');
    if (st.conns >= cfg.maxConnsPerIp) {
      log(`[tcp] refused ${ip}: ${st.conns} connections open`);
      return rejectUpgrade(socket, 429, 'Too many connections');
    }
    if (st.connTokens < 1) {
      log(`[tcp] refused ${ip}: connect rate`);
      return rejectUpgrade(socket, 429, 'Too many requests');
    }
    st.connTokens -= 1;
    // Reserve the slot now so concurrent handshakes can't overshoot the caps.
    st.conns++; total++;
    let released = false;
    let attached = false;
    const release = () => { if (!released) { released = true; st.conns--; total--; } };
    socket.once('close', () => { if (!attached) release(); });
    wss.handleUpgrade(req, socket, head, (ws) => {
      attached = true;
      onConnection(ws, ip, st, release);
    });
  }

  function onConnection(ws, ip, st, release) {
    const id = nextId++;
    const started = Date.now();
    let phase = 'handshake'; // handshake → connecting → open → closed
    let tcp = null;
    let target = '';
    let up = 0, down = 0;
    let inflight = 0;          // bytes sent to the client and not yet acked
    let tcpWriteBlocked = false;
    let throttledUntil = 0;
    let throttleTimer = null;
    let reason = '';
    live.add(ws);

    const send = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
    const fail = (code, message, wsCode = 1000) => {
      reason ||= code;
      send({ op: 'error', code, message });
      ws.close(wsCode, code);
      tcp?.destroy();
    };

    const handshakeTimer = setTimeout(() => fail('ETIMEDOUT', 'no request'), cfg.handshakeTimeoutMs);
    let idleTimer = null;
    const touch = () => {
      if (!cfg.idleTimeoutMs) return;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { reason = 'idle'; ws.close(4010, 'idle timeout'); tcp?.destroy(); }, cfg.idleTimeoutMs);
    };
    const lifeTimer = cfg.maxLifetimeMs ? setTimeout(() => { reason = 'lifetime'; ws.close(4011, 'lifetime limit'); tcp?.destroy(); }, cfg.maxLifetimeMs) : null;

    const updateFlow = () => {
      if (!tcp || phase !== 'open') return;
      const throttled = throttledUntil > Date.now();
      if (inflight > cfg.window || throttled) tcp.pause(); else tcp.resume();
      if (tcpWriteBlocked || throttled) ws.pause(); else ws.resume();
      if (throttled && !throttleTimer) {
        throttleTimer = setTimeout(() => { throttleTimer = null; updateFlow(); }, throttledUntil - Date.now());
      }
    };
    // Charge n bytes to the connection and the client IP; false = connection closed for a limit.
    const account = (n) => {
      refill(st);
      st.hourBytes += n;
      st.byteTokens -= n;
      if (up + down > cfg.maxBytesPerConn) { reason = 'byte cap'; fail('EDQUOT', 'per-connection byte limit', 4008); return false; }
      if (st.hourBytes > cfg.maxBytesPerIpPerHour) { reason = 'hourly cap'; fail('EDQUOT', 'hourly byte limit', 4008); return false; }
      if (st.byteTokens < 0) {
        throttledUntil = Date.now() + Math.ceil((-st.byteTokens / cfg.bytesPerSecPerIp) * 1000);
        updateFlow();
      }
      touch();
      return true;
    };

    async function start(req) {
      const host = String(req.host || '').replace(/^\[(.*)\]$/, '$1');
      const family = net.isIP(host);
      if (!family && !HOSTNAME_RE.test(host)) return fail('EINVAL', 'bad host');
      let addrs;
      try {
        addrs = family ? [{ address: host, family }] : await Promise.race([
          resolve(host),
          new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'EAI_AGAIN' })), cfg.connectTimeoutMs).unref?.()),
        ]);
      } catch (err) {
        return fail(err?.code === 'ENOTFOUND' || err?.code === 'ENODATA' ? 'ENOTFOUND' : 'EAI_AGAIN', 'lookup failed');
      }
      if (ws.readyState !== 1) return;
      const usable = addrs.filter((a) => !isBlockedAddress(a.address, { allow, deny }));
      if (req.op === 'resolve') {
        reason = 'resolve';
        log(`[tcp] #${id} ${ip} resolve ${host} → ${usable.length}/${addrs.length} usable`);
        if (!usable.length) return fail(addrs.length ? 'EACCES' : 'ENOTFOUND', addrs.length ? 'only blocked addresses' : 'no addresses');
        send({ op: 'resolved', addresses: usable.map((a) => ({ address: a.address, family: a.family })) });
        return ws.close(1000);
      }
      const port = Number(req.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return fail('EINVAL', 'bad port');
      if (!ports.has(port)) {
        log(`[tcp] #${id} ${ip} refused ${host}:${port}: port not allowed`);
        return fail('EACCES', `port ${port} not allowed by relay policy`);
      }
      if (!usable.length) {
        log(`[tcp] #${id} ${ip} refused ${host}:${port}: ${addrs.length ? 'blocked address' : 'no address'}`);
        return fail(addrs.length ? 'EACCES' : 'ENOTFOUND', addrs.length ? 'address blocked by relay policy' : 'no addresses');
      }
      const { address } = usable[0];
      target = `${host === address ? '' : host + '→'}${address}:${port}`;
      log(`[tcp] #${id} ${ip} connect ${target}`);
      phase = 'connecting';
      const forward = (chunk) => {
        down += chunk.length;
        inflight += chunk.length;
        if (!account(chunk.length)) return;
        ws.send(chunk, { binary: true });
        updateFlow();
      };
      const opened = (remoteAddress, remotePort) => {
        phase = 'open';
        touch();
        send({ op: 'connected', remoteAddress, remotePort, family: net.isIP(remoteAddress) });
      };
      if (cfg.upstreamProxy) {
        // Through an HTTP CONNECT proxy (egress that only allows proxied traffic). The address
        // policy above already vetted what the name resolves to; the proxy dials the name.
        const proxy = new URL(cfg.upstreamProxy);
        tcp = net.connect({ host: proxy.hostname, port: Number(proxy.port) || 80, timeout: cfg.connectTimeoutMs, allowHalfOpen: true });
        tcp.setNoDelay(true);
        tcp.once('timeout', () => { if (phase === 'connecting') fail('ETIMEDOUT', 'connect timeout'); });
        tcp.once('connect', () => tcp.write(`CONNECT ${net.isIP(host) === 6 ? `[${host}]` : host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`));
        let head = Buffer.alloc(0);
        const onHead = (chunk) => {
          head = Buffer.concat([head, chunk]);
          const end = head.indexOf('\r\n\r\n');
          if (end < 0) { if (head.length > 16384) fail('EPROTO', 'proxy reply too long'); return; }
          tcp.off('data', onHead);
          const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(head.subarray(0, end).toString('latin1'))?.[1]);
          if (status !== 200) return fail(status === 403 || status === 407 ? 'EACCES' : 'ECONNREFUSED', `proxy answered ${status || '?'}`);
          tcp.setTimeout(0);
          opened(address, port);
          tcp.on('data', forward);
          if (head.length > end + 4) forward(head.subarray(end + 4));
        };
        tcp.on('data', onHead);
      } else {
        // Connect to the vetted IP literal: no second lookup, so no rebinding window.
        // allowHalfOpen: the peer's FIN must not end our side; the client decides with {"op":"shutdown"}
        tcp = net.connect({ host: address, port, timeout: cfg.connectTimeoutMs, allowHalfOpen: true });
        tcp.setNoDelay(true);
        tcp.once('timeout', () => { if (phase === 'connecting') fail('ETIMEDOUT', 'connect timeout'); });
        tcp.once('connect', () => {
          tcp.setTimeout(0);
          if (isBlockedAddress(tcp.remoteAddress, { allow, deny })) return fail('EACCES', 'address blocked by relay policy');
          opened(tcp.remoteAddress, tcp.remotePort);
        });
        tcp.on('data', forward);
      }
      tcp.on('drain', () => { tcpWriteBlocked = false; updateFlow(); });
      tcp.on('end', () => send({ op: 'eof' }));
      tcp.on('error', (err) => { reason ||= err.code || 'error'; send({ op: 'error', code: err.code || 'EIO', message: 'socket error' }); });
      tcp.on('close', () => { if (ws.readyState === 1) ws.close(1000); });
    }

    ws.on('message', (data, isBinary) => {
      if (phase === 'handshake') {
        clearTimeout(handshakeTimer);
        let req;
        try { req = !isBinary && data.length <= 1024 ? JSON.parse(data.toString()) : null; } catch { req = null; }
        if (!req || (req.op !== 'connect' && req.op !== 'resolve')) return fail('EPROTO', 'expected connect or resolve');
        phase = 'resolving';
        start(req).catch(() => fail('EIO', 'relay error'));
        return;
      }
      if (phase !== 'open') return fail('EPROTO', 'data before connected');
      if (isBinary) {
        up += data.length;
        if (!account(data.length)) return;
        if (!tcp.write(data)) { tcpWriteBlocked = true; updateFlow(); }
        return;
      }
      let ctl;
      try { ctl = data.length <= 256 ? JSON.parse(data.toString()) : null; } catch { ctl = null; }
      if (ctl?.op === 'ack' && Number.isFinite(ctl.n) && ctl.n > 0) { inflight = Math.max(0, inflight - ctl.n); updateFlow(); }
      else if (ctl?.op === 'shutdown') tcp.end();
      else fail('EPROTO', 'bad control frame');
    });

    ws.on('close', () => {
      phase = 'closed';
      clearTimeout(handshakeTimer); clearTimeout(idleTimer); clearTimeout(lifeTimer); clearTimeout(throttleTimer);
      tcp?.destroy();
      live.delete(ws);
      release();
      if (target) log(`[tcp] #${id} ${ip} closed ${target} up=${up} down=${down} ms=${Date.now() - started}${reason ? ` reason=${reason}` : ''}`);
    });
    ws.on('error', () => { reason ||= 'ws error'; tcp?.destroy(); });
  }

  // ── Wisp at /wisp (tabkernel, docs/TABKERNEL.md) ──
  // The same relay for unkernel's guest network: Wisp v1
  // (https://github.com/MercuryWorkshop/wisp-protocol) multiplexes the guest's
  // TCP streams over one WebSocket, because unkernel's kernel worker can only
  // take a Wisp server. Each stream goes through exactly the policy above:
  // allowed ports, the address block lists checked after resolving and the
  // checked literal dialed, per-IP and global connection caps, the connect
  // rate, the per-IP byte bucket and hourly budget, the per-stream byte cap
  // and the idle/lifetime timeouts. The WebSocket needs an allowed Origin and
  // a token (POST /tcp/token?use=wisp gives one that lasts a day, because the
  // client reconnects with the URL it was given). No UDP: such a stream is
  // closed (0x48), as unkernel expects of a server without it.
  // One WebSocket carries every stream, so a frame over the limit would end them all: room for any one packet
  const wispWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024, perMessageDeflate: false });
  const WISP_CREDIT = 128;
  const WISP_TOKEN_TTL_MS = 24 * 60 * 60_000;
  const W = { CONNECT: 1, DATA: 2, CONTINUE: 3, CLOSE: 4 };
  // Close reasons: 0x02 voluntary, 0x03 network error, 0x41 invalid, 0x42 unreachable,
  // 0x43 timeout, 0x44 refused, 0x48 blocked, 0x49 throttled
  const R = { VOLUNTARY: 0x02, NETWORK: 0x03, INVALID: 0x41, UNREACHABLE: 0x42, TIMEOUT: 0x43, REFUSED: 0x44, BLOCKED: 0x48, THROTTLED: 0x49 };

  function handleWispUpgrade(req, socket, head) {
    const url = new URL(req.url, 'http://localhost');
    const ip = clientIp(req);
    if (!originAllowed(req.headers['origin'], cfg.allowedOrigins)) {
      log(`[wisp] refused ${ip}: origin ${req.headers['origin'] || '(none)'}`);
      return rejectUpgrade(socket, 403, 'Forbidden');
    }
    if (!tokenValid(url.searchParams.get('t'), ip)) {
      log(`[wisp] refused ${ip}: bad or expired token`);
      return rejectUpgrade(socket, 401, 'Unauthorized');
    }
    wispWss.handleUpgrade(req, socket, head, (ws) => onWisp(ws, ip));
  }

  function onWisp(ws, ip) {
    const sid = nextId++;
    const st = ipState(ip);
    const streams = new Map();
    live.add(ws);
    let opened = 0;
    const packet = (type, id, payload) => {
      const b = Buffer.allocUnsafe(5 + payload.length);
      b[0] = type; b.writeUInt32LE(id >>> 0, 1);
      payload.copy ? payload.copy(b, 5) : b.set(payload, 5);
      return b;
    };
    const sendWs = (b) => { if (ws.readyState === 1) ws.send(b, { binary: true }); };
    const sendContinue = (id, n) => { const p = Buffer.alloc(4); p.writeUInt32LE(n); sendWs(packet(W.CONTINUE, id, p)); };
    // nginx closes a WebSocket that reads nothing for an hour: ping
    const pinger = setInterval(() => { try { ws.ping(); } catch { /* closing */ } }, 45_000);
    pinger.unref?.();
    // Server → client has no flow control in Wisp v1: pause the sockets while the WebSocket's buffer is full
    let wsBlocked = false;
    const checkWs = () => {
      if (ws.readyState !== 1) return;
      if (ws.bufferedAmount > cfg.window) {
        if (!wsBlocked) { wsBlocked = true; for (const s of streams.values()) s.flow(); }
        setTimeout(checkWs, 25).unref?.();
      } else if (wsBlocked) { wsBlocked = false; for (const s of streams.values()) s.flow(); }
    };

    function openStream(id, payload) {
      if (streams.has(id) || payload.length < 4) return sendWs(packet(W.CLOSE, id, Buffer.from([R.INVALID])));
      const kind = payload[0];
      const port = payload.readUInt16LE(1);
      const host = payload.subarray(3).toString('utf8').replace(/^\[(.*)\]$/, '$1');
      const s = { id, tcp: null, phase: 'resolving', target: '', up: 0, down: 0, started: Date.now(), queue: [], recv: 0, writeBlocked: false, throttledUntil: 0, throttleTimer: null, idleTimer: null, lifeTimer: null, reason: '', released: false, flow: () => {} };
      const closeStream = (reason, why) => {
        if (s.phase === 'closed') return;
        s.phase = 'closed';
        s.reason ||= why || '';
        streams.delete(id);
        clearTimeout(s.idleTimer); clearTimeout(s.lifeTimer); clearTimeout(s.throttleTimer);
        s.tcp?.destroy();
        if (reason !== null) sendWs(packet(W.CLOSE, id, Buffer.from([reason])));
        if (!s.released) { s.released = true; st.conns--; total--; }
        if (s.target) log(`[wisp] #${sid}.${id} ${ip} closed ${s.target} up=${s.up} down=${s.down} ms=${Date.now() - s.started}${s.reason ? ` reason=${s.reason}` : ''}`);
      };
      s.close = closeStream;
      if (kind !== 1) return sendWs(packet(W.CLOSE, id, Buffer.from([R.BLOCKED]))); // UDP: not carried
      refill(st);
      if (total >= cfg.maxConns || st.conns >= cfg.maxConnsPerIp || st.connTokens < 1) {
        log(`[wisp] #${sid} ${ip} refused ${host}:${port}: ${st.connTokens < 1 ? 'connect rate' : `${st.conns} connections open`}`);
        return sendWs(packet(W.CLOSE, id, Buffer.from([R.THROTTLED])));
      }
      st.connTokens -= 1;
      st.conns++; total++;
      streams.set(id, s);
      opened++;
      const touch = () => {
        if (!cfg.idleTimeoutMs) return;
        clearTimeout(s.idleTimer);
        s.idleTimer = setTimeout(() => closeStream(R.TIMEOUT, 'idle'), cfg.idleTimeoutMs);
        s.idleTimer.unref?.();
      };
      if (cfg.maxLifetimeMs) { s.lifeTimer = setTimeout(() => closeStream(R.TIMEOUT, 'lifetime'), cfg.maxLifetimeMs); s.lifeTimer.unref?.(); }
      touch();
      s.flow = () => {
        if (!s.tcp || s.phase !== 'open') return;
        const throttled = s.throttledUntil > Date.now();
        if (wsBlocked || throttled) s.tcp.pause(); else s.tcp.resume();
        if (throttled && !s.throttleTimer) {
          s.throttleTimer = setTimeout(() => { s.throttleTimer = null; s.flow(); }, s.throttledUntil - Date.now());
        }
      };
      s.account = (n) => {
        refill(st);
        st.hourBytes += n;
        st.byteTokens -= n;
        if (s.up + s.down > cfg.maxBytesPerConn) { closeStream(R.THROTTLED, 'byte cap'); return false; }
        if (st.hourBytes > cfg.maxBytesPerIpPerHour) { closeStream(R.THROTTLED, 'hourly cap'); return false; }
        if (st.byteTokens < 0) { s.throttledUntil = Date.now() + Math.ceil((-st.byteTokens / cfg.bytesPerSecPerIp) * 1000); s.flow(); }
        touch();
        return true;
      };
      s.write = (chunk) => {
        if (!s.tcp.write(chunk)) s.writeBlocked = true;
      };
      start().catch(() => closeStream(R.NETWORK, 'relay error'));

      async function start() {
        const family = net.isIP(host);
        if (!family && !HOSTNAME_RE.test(host)) return closeStream(R.INVALID, 'bad host');
        if (!ports.has(port)) {
          log(`[wisp] #${sid}.${id} ${ip} refused ${host}:${port}: port not allowed`);
          return closeStream(R.BLOCKED, 'port');
        }
        let addrs;
        try {
          addrs = family ? [{ address: host, family }] : await Promise.race([
            resolve(host),
            new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'EAI_AGAIN' })), cfg.connectTimeoutMs).unref?.()),
          ]);
        } catch {
          return closeStream(R.UNREACHABLE, 'lookup failed');
        }
        if (s.phase === 'closed') return;
        const usable = addrs.filter((a) => !isBlockedAddress(a.address, { allow, deny }));
        if (!usable.length) {
          log(`[wisp] #${sid}.${id} ${ip} refused ${host}:${port}: ${addrs.length ? 'blocked address' : 'no address'}`);
          return closeStream(addrs.length ? R.BLOCKED : R.UNREACHABLE, addrs.length ? 'blocked' : 'no address');
        }
        const { address } = usable[0];
        s.target = `${host === address ? '' : host + '→'}${address}:${port}`;
        log(`[wisp] #${sid}.${id} ${ip} connect ${s.target}`);
        s.phase = 'connecting';
        const ready = () => {
          s.phase = 'open';
          for (const chunk of s.queue.splice(0)) s.write(chunk);
          s.flow();
        };
        const forward = (chunk) => {
          s.down += chunk.length;
          if (!s.account(chunk.length)) return;
          sendWs(packet(W.DATA, id, chunk));
          if (ws.bufferedAmount > cfg.window) checkWs();
        };
        let tcp;
        if (cfg.upstreamProxy) {
          const proxy = new URL(cfg.upstreamProxy);
          tcp = s.tcp = net.connect({ host: proxy.hostname, port: Number(proxy.port) || 80, timeout: cfg.connectTimeoutMs });
          tcp.once('connect', () => tcp.write(`CONNECT ${net.isIP(host) === 6 ? `[${host}]` : host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`));
          let headBuf = Buffer.alloc(0);
          const onHead = (chunk) => {
            headBuf = Buffer.concat([headBuf, chunk]);
            const end = headBuf.indexOf('\r\n\r\n');
            if (end < 0) { if (headBuf.length > 16384) closeStream(R.NETWORK, 'proxy reply too long'); return; }
            tcp.off('data', onHead);
            const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(headBuf.subarray(0, end).toString('latin1'))?.[1]);
            if (status !== 200) return closeStream(status === 403 || status === 407 ? R.BLOCKED : R.REFUSED, `proxy ${status || '?'}`);
            tcp.setTimeout(0);
            tcp.on('data', forward);
            ready();
            if (headBuf.length > end + 4) forward(headBuf.subarray(end + 4));
          };
          tcp.on('data', onHead);
        } else {
          tcp = s.tcp = net.connect({ host: address, port, timeout: cfg.connectTimeoutMs });
          tcp.once('connect', () => {
            tcp.setTimeout(0);
            if (isBlockedAddress(tcp.remoteAddress, { allow, deny })) return closeStream(R.BLOCKED, 'blocked');
            tcp.on('data', forward);
            ready();
          });
        }
        tcp.setNoDelay(true);
        tcp.once('timeout', () => { if (s.phase === 'connecting') closeStream(R.TIMEOUT, 'connect timeout'); });
        tcp.on('drain', () => {
          s.writeBlocked = false;
          if (s.recv) { s.recv = 0; sendContinue(id, WISP_CREDIT); }
        });
        tcp.on('error', (err) => { s.reason ||= err.code || 'error'; });
        tcp.on('close', () => closeStream(s.phase === 'connecting' ? (s.reason === 'ECONNREFUSED' ? R.REFUSED : R.UNREACHABLE) : R.VOLUNTARY));
      }
    }

    function streamData(id, payload) {
      const s = streams.get(id);
      if (!s) return;
      s.up += payload.length;
      if (!s.account(payload.length)) return;
      if (s.phase === 'open') s.write(payload); else s.queue.push(Buffer.from(payload));
      // Credit back: every half window, once the socket has taken what came
      if (++s.recv >= WISP_CREDIT / 2 && !s.writeBlocked && s.phase === 'open') { s.recv = 0; sendContinue(id, WISP_CREDIT); }
    }

    ws.on('message', (data, isBinary) => {
      if (!isBinary || data.length < 5) { ws.close(1002, 'not wisp'); return; }
      const type = data[0];
      const id = data.readUInt32LE(1);
      const payload = data.subarray(5);
      if (type === W.CONNECT) openStream(id, payload);
      else if (type === W.DATA) streamData(id, payload);
      else if (type === W.CLOSE) streams.get(id)?.close(null, 'client');
    });
    ws.on('close', () => {
      clearInterval(pinger);
      live.delete(ws);
      for (const s of [...streams.values()]) s.close(null, 'wisp closed');
      log(`[wisp] #${sid} ${ip} session closed (${opened} streams)`);
    });
    ws.on('error', () => {});
    sendContinue(0, WISP_CREDIT);
  }

  return {
    handleUpgrade,
    handleWispUpgrade,
    handleToken,
    issueToken,
    stats: () => ({ connections: total, ips: perIp.size }),
    close() {
      clearInterval(sweep);
      for (const ws of live) ws.terminate();
      wss.close();
      wispWss.close();
    },
  };
}

// --- Browser app: browse origins (docs/BROWSER.md) ---
// Each site the desktop's Browser app shows lives on its own origin, one DNS
// label per real origin (src/browser/origin-map.ts): https://{key}.web.<domain>.
// Those hosts serve only three scripts and a bootstrap page that installs the
// origin's service worker; all content comes from the app's broker in the
// user's page. They never serve the app, /api, /tcp or anything else.
//   TABCOMPUTER_BROWSE_ORIGIN       template; default https://{key}.web.<brand domain> on the brand
//                             domain and its instances (music.<domain>, …), http://{key}.localhost:PORT
//                             on localhost, else off. Needs wildcard DNS and a *.web.<domain> certificate.
//   TABCOMPUTER_BROWSE_APP_ORIGINS  origins (with *. wildcards) whose Browser may use them; default the
//                             brand domain and its subdomains, or http://localhost:PORT
//   TABCOMPUTER_BROWSE=0            off
export function browseConfigFor(hostHeader, env = process.env, brand = profileFor(hostHeader)?.brand) {
  if (env.TABCOMPUTER_BROWSE === '0') return null;
  const host = String(hostHeader || '').toLowerCase();
  let template = env.TABCOMPUTER_BROWSE_ORIGIN || '';
  let apps = envList(env.TABCOMPUTER_BROWSE_APP_ORIGINS);
  if (!template) {
    const local = /^(?:[a-z0-9-]+\.)*localhost(:\d+)?$/.exec(host);
    const domain = String(brand?.domain || '').toLowerCase();
    if (local) {
      template = `http://{key}.localhost${local[1] || ''}`;
      apps ||= [`http://localhost${local[1] || ''}`];
    } else if (domain && (host === domain || host.endsWith('.' + domain))) {
      template = `https://{key}.web.${domain}`;
      apps ||= [`https://${domain}`, `https://*.${domain}`];
    } else return null;
  }
  template = template.toLowerCase().replace(/\/+$/, '');
  const tm = /^(https?):\/\/\{key\}\.([a-z0-9.-]+(?::\d+)?)$/.exec(template);
  if (!tm) return null;
  apps ||= [`${tm[1]}://${tm[2]}`];
  return {
    template,
    scheme: tm[1],
    suffix: tm[2],                       // host[:port] after "{key}."
    apps: apps.map((a) => a.toLowerCase()),
  };
}

/** The app origin a request to the app host comes from (for /browse/config.json). */
function appOriginOf(req, cfg) {
  return `${cfg.scheme}://${String(req.headers.host || '').toLowerCase()}`;
}

/** The browse key when `hostHeader` is a browse host of `cfg`, else null. */
export function browseKeyOf(hostHeader, cfg) {
  if (!cfg || !hostHeader) return null;
  const host = String(hostHeader).toLowerCase();
  if (!host.endsWith('.' + cfg.suffix)) return null;
  const key = host.slice(0, -cfg.suffix.length - 1);
  if (/^guest--/.test(key)) return null; // a guest's host (localhost shares the zone)
  if (APP_LABEL.test(key)) return null;  // an app's host (below)
  // Keys are one label with at least one dash (a dot of the real host): never "www" or "api"
  return /^[a-z0-9-]{1,63}$/.test(key) && key.includes('-') && !key.startsWith('-') && !key.endsWith('-') ? key : null;
}

function browseHeaders(cfg) {
  const browseAny = `${cfg.scheme}://*.${cfg.suffix}`;
  return {
    'cross-origin-embedder-policy': 'credentialless',
    'cross-origin-resource-policy': 'cross-origin',
    'origin-agent-cluster': '?1',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors ${cfg.apps.join(' ')} ${browseAny}`,
  };
}

const BROWSE_SCRIPTS = new Set(['sw.js', 'boot.js', 'client.js', 'shim.js']);

async function handleBrowseHost(req, res, cfg) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const headers = browseHeaders(cfg);
  if (pathname.startsWith('/__tc/')) {
    const name = pathname.slice('/__tc/'.length);
    if (!BROWSE_SCRIPTS.has(name)) { res.writeHead(404, headers); return res.end(); }
    try {
      const data = await readFile(join(STATIC_DIR, 'browse', name));
      res.writeHead(200, {
        ...headers,
        'content-type': 'application/javascript; charset=utf-8',
        'cache-control': 'no-cache',
        ...(name === 'sw.js' ? { 'service-worker-allowed': '/' } : {}),
      });
      return res.end(data);
    } catch {
      res.writeHead(404, headers);
      return res.end();
    }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') { res.writeHead(405, headers); return res.end(); }
  const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title></title>`
    + `<script src="/__tc/boot.js" data-apps="${esc(cfg.apps.join(' '))}"></script></head><body></body></html>`;
  res.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : html);
}

// --- Apps: app origins (docs/APPS.md "The page's origin") ---
// An installed app's page lives on an origin of its own, one label in the
// browse zone: app--<id>--<16 hex>.<zone> (src/apps/frame.ts makes the label).
// Its `--` runs can't be a browse key's, so the two never meet. Such a host
// serves only /__tabcomputer/: the frame that holds the port to the tab, the
// origin's service worker, tab.js, and page.js (the page of an app that has
// none of its own). The app's own files and its backend
// are answered by the tab, through that worker. Never the app shell, /api,
// /tcp or anything else: script on an app origin must find nothing here.
// Where there are no browse origins there are no app origins, and the tab
// shows an app's page on its own origin instead (and says so).
const APP_LABEL = /^app--[a-z0-9]{1,24}--[a-f0-9]{16}$/;
const APP_HOST_SCRIPTS = new Set(['frame.js', 'sw.js', 'tab.js', 'page.js']);

/** The app label when `hostHeader` is an app host of `cfg` (browseConfigFor), else null. */
export function appLabelOf(hostHeader, cfg) {
  if (!cfg || !hostHeader) return null;
  const host = String(hostHeader).toLowerCase();
  if (!host.endsWith('.' + cfg.suffix)) return null;
  const label = host.slice(0, -cfg.suffix.length - 1);
  return APP_LABEL.test(label) ? label : null;
}

/** Origins (with *. wildcards) whose tab may frame an app host: the Browser's, and on localhost its guests and other names */
export function appFramers(cfg) {
  const local = /^localhost(:\d+)?$/.test(cfg.suffix);
  return [...new Set([...cfg.apps, ...(local ? [`${cfg.scheme}://*.${cfg.suffix}`] : [])])];
}

const APP_HOST_HEADERS = {
  'cross-origin-embedder-policy': 'credentialless',
  'cross-origin-resource-policy': 'cross-origin',
  'origin-agent-cluster': '?1',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex',
};

async function handleAppHost(req, res, cfg) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const headers = APP_HOST_HEADERS;
  const framers = appFramers(cfg);
  const plain = (status, text) => { res.writeHead(status, { ...headers, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end(text); };
  if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'Method not allowed');
  if (pathname === '/__tabcomputer/frame.html') {
    const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const html = `<!doctype html><html><head><meta charset="utf-8"><title></title>`
      // (no background of its own: the tab paints the frame in the app page's color, so nothing is white for a moment in the dark appearance)
      + `<style>html,body{margin:0;height:100%;overflow:hidden;font:14px system-ui,sans-serif}iframe{display:block;width:100%;height:100%;border:0}</style></head>`
      + `<body><script src="/__tabcomputer/frame.js" data-apps="${esc(framers.join(' '))}" data-zone="${esc(cfg.suffix)}"></script></body></html>`;
    res.writeHead(200, {
      ...headers, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
      // The frame's own page: its script and the app's page under it, nothing from anywhere else
      'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; frame-ancestors ${framers.join(' ')}`,
    });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }
  if (pathname.startsWith('/__tabcomputer/')) {
    const name = pathname.slice('/__tabcomputer/'.length);
    if (!APP_HOST_SCRIPTS.has(name)) return plain(404, 'Not found');
    try {
      const data = await readFile(join(STATIC_DIR, 'apphost', name));
      res.writeHead(200, {
        ...headers, 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache',
        ...(name === 'sw.js' ? { 'service-worker-allowed': '/' } : {}),
      });
      return res.end(req.method === 'HEAD' ? undefined : data);
    } catch { return plain(404, 'Not found'); }
  }
  // Everything else is the app's, answered by its tab through the service worker
  return plain(503, 'This address is an app of tabcomputer. It shows when the app is opened from the desktop.');
}

// --- Browser app: server-side fetch, for local measurement only ---
// The product path is TLS in the page over /tcp (the server only sees
// ciphertext). This transport makes the *server* do the request, so it sees
// plaintext: it exists only to compare the two on the scoreboard, is off unless
// TABCOMPUTER_BROWSE_SERVER_FETCH=1, and must never be set in production (owner
// decision, docs/BROWSER.md). Same address policy as the relay.
const BROWSE_SERVER_FETCH = process.env.TABCOMPUTER_BROWSE_SERVER_FETCH === '1';
const browseAgents = { 'https:': new https.Agent({ keepAlive: true, maxSockets: 6 }), 'http:': new http.Agent({ keepAlive: true, maxSockets: 6 }) };

async function handleBrowseFetch(req, res) {
  const fail = (status, msg) => { res.writeHead(status, { 'content-type': 'text/plain' }); res.end(msg); };
  const browse = browseConfigFor(req.headers.host);
  const origin = req.headers.origin;
  if (req.method !== 'POST' || !browse || (origin && origin !== `${browse.scheme}://${String(req.headers.host).toLowerCase()}`)) return fail(403, 'forbidden');
  let target, method, headers;
  try {
    target = new URL(String(req.headers['x-tc-url']));
    method = String(req.headers['x-tc-method'] || 'GET').toUpperCase();
    headers = JSON.parse(decodeURIComponent(String(req.headers['x-tc-headers'] || '%5B%5D')));
  } catch { return fail(400, 'bad request'); }
  if (!/^https?:$/.test(target.protocol) || !/^[A-Z]+$/.test(method)) return fail(400, 'bad request');
  const host = target.hostname.replace(/^\[|\]$/g, '');
  let addrs;
  try { addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true, verbatim: true }); } catch { return fail(502, 'ENOTFOUND'); }
  const usable = addrs.filter((a) => !isBlockedAddress(a.address, { allow: cidrBlockList(envList(process.env.TABCOMPUTER_TCP_ALLOW_CIDRS) || []), deny: cidrBlockList([]) }));
  if (!usable.length) return fail(403, 'address blocked by relay policy');
  const port = Number(target.port) || (target.protocol === 'https:' ? 443 : 80);
  if (!(envList(process.env.TABCOMPUTER_TCP_PORTS) || TCP_DEFAULT_PORTS).map(Number).includes(port)) return fail(403, 'port blocked');
  const flat = {};
  for (const [k, v] of headers) { const n = String(k).toLowerCase(); if (n !== 'host' && n !== 'connection' && n !== 'content-length' && n !== 'transfer-encoding') flat[k] = flat[k] ? `${flat[k]}, ${v}` : String(v); }
  const mod = target.protocol === 'https:' ? https : http;
  const up = mod.request({
    host: usable[0].address, port, method, path: target.pathname + target.search, servername: net.isIP(host) ? undefined : host,
    headers: { ...flat, host: target.host }, agent: browseAgents[target.protocol], timeout: 30000,
  }, (r) => {
    const pairs = [];
    for (let i = 0; i < r.rawHeaders.length; i += 2) pairs.push([r.rawHeaders[i], r.rawHeaders[i + 1]]);
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'x-tc-status': String(r.statusCode), 'x-tc-status-text': encodeURIComponent(r.statusMessage || ''), 'x-tc-headers': encodeURIComponent(JSON.stringify(pairs)) });
    r.pipe(res);
  });
  up.on('timeout', () => up.destroy(new Error('timeout')));
  up.on('error', (e) => { if (!res.headersSent) fail(502, e.code || 'EIO'); else res.destroy(); });
  req.pipe(up);
}

// --- WebSocket proxy for Anthropic's API (/api/ws-proxy) ---
// A page's WebSocket can't send headers, and Claude Code's voice stream
// (wss://api.anthropic.com/api/ws/speech_to_text/voice_stream) authenticates
// with `Authorization: Bearer <oauth token>`. claude --vm's `ws`
// (src/claude-vm/extract.ts, wsShimSource) connects here instead and sends
// the real URL and headers as its first message (never in the URL, so tokens
// stay out of access logs); this server opens the upstream WebSocket with
// them and pipes frames both ways, text and binary, and the close codes.
// Protocol (docs/CLAUDE_VM.md, "Voice"):
//   client → first frame, text: {"url": "wss://api.anthropic.com/...", "headers": {...}, "protocols": [...]}
//   server → first frame, text: {"type": "open", "protocol": "..."}
//                             | {"type": "unexpected-response", "status": 401, "headers": {...}}
//                             | {"type": "error", "message": "..."}
//   after "open": every frame in either direction is the upstream's own.
// Only WS_PROXY_HOSTS are reachable, so it is no open relay. A browser page of
// another site can't use it (its Origin isn't this host); a client without an
// Origin isn't a browser and could reach the API itself.
// TABCOMPUTER_ANTHROPIC_WS_UPSTREAM (tests): the ws(s)://host:port standing in
// for https://api.anthropic.com.
export const WS_PROXY_PATH = '/api/ws-proxy';
const WS_PROXY_HOSTS = new Set(['api.anthropic.com']);
const WS_PROXY_DROP_HEADERS = /^(host|connection|upgrade|origin|cookie|content-length|transfer-encoding|keep-alive|te|trailer|expect|proxy-.*|sec-websocket-.*)$/i;

export function createWsProxy({ upstreamOrigin = process.env.TABCOMPUTER_ANTHROPIC_WS_UPSTREAM || '', maxPerIp = 8, maxTotal = 500, log = console.log } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024, perMessageDeflate: false });
  const perIp = new Map();
  const live = new Set();
  const clientIp = (req) => {
    const peer = req.socket.remoteAddress || '';
    if (peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1') {
      const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (xff.length) return xff[xff.length - 1];
    }
    return peer;
  };
  /** The upstream URL for an allowed `wss://` URL, else null */
  const upstreamOf = (raw) => {
    let u;
    try { u = new URL(String(raw)); } catch { return null; }
    if (u.protocol !== 'wss:' || !WS_PROXY_HOSTS.has(u.hostname) || (u.port && u.port !== '443') || u.username || u.password) return null;
    if (!upstreamOrigin) return u.href;
    return upstreamOrigin.replace(/\/+$/, '') + u.pathname + u.search;
  };
  const headersOf = (h) => {
    const out = {};
    if (!h || typeof h !== 'object') return out;
    for (const [k, v] of Object.entries(h)) {
      if (typeof v !== 'string' && typeof v !== 'number') continue;
      if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(k) || WS_PROXY_DROP_HEADERS.test(k)) continue;
      const s = String(v);
      if (/[\r\n\0]/.test(s)) continue;
      out[k] = s;
    }
    return out;
  };
  // ws's close() takes 1000 and 3000-4999 (and the other sendable codes); 1005 is "no code"
  const closeWith = (ws, code, reason) => {
    try {
      if (code === 1005 || code === undefined) ws.close();
      else if (code === 1006) ws.terminate();
      else ws.close(code, reason);
    } catch { try { ws.close(1011); } catch { ws.terminate(); } }
  };

  function handleUpgrade(req, socket, head) {
    const origin = req.headers['origin'];
    if (origin) {
      let oh = '';
      try { oh = new URL(origin).host.toLowerCase(); } catch { /* bad origin */ }
      if (oh !== String(req.headers.host || '').toLowerCase()) return rejectUpgrade(socket, 403, 'Forbidden');
    }
    const ip = clientIp(req);
    const n = perIp.get(ip) || 0;
    if (live.size >= maxTotal) return rejectUpgrade(socket, 503, 'Busy');
    if (n >= maxPerIp) return rejectUpgrade(socket, 429, 'Too many connections');
    perIp.set(ip, n + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const m = (perIp.get(ip) || 1) - 1;
      if (m > 0) perIp.set(ip, m); else perIp.delete(ip);
    };
    socket.once('close', release);
    wss.handleUpgrade(req, socket, head, (client) => onClient(client, ip, release));
  }

  function onClient(client, ip, release) {
    live.add(client);
    let upstream = null;
    let opened = false;
    let target = '';
    const pending = [];
    const started = Date.now();
    const hello = setTimeout(() => closeWith(client, 1008, 'no request'), 10_000);
    const fail = (msg, code = 1011) => {
      try { client.send(JSON.stringify({ type: 'error', message: msg })); } catch { /* gone */ }
      closeWith(client, code, msg.slice(0, 120));
    };
    client.on('message', (data, isBinary) => {
      if (upstream) {
        if (opened) upstream.send(data, { binary: isBinary });
        else pending.push([data, isBinary]);
        return;
      }
      clearTimeout(hello);
      let reqMsg;
      try { reqMsg = isBinary ? null : JSON.parse(String(data)); } catch { reqMsg = null; }
      const url = reqMsg && upstreamOf(reqMsg.url);
      if (!url) return fail('ws-proxy: only wss://api.anthropic.com is reachable here', 1008);
      target = new URL(reqMsg.url).pathname;
      const protocols = Array.isArray(reqMsg.protocols) ? reqMsg.protocols.filter((p) => typeof p === 'string') : typeof reqMsg.protocols === 'string' ? [reqMsg.protocols] : [];
      try {
        upstream = new WebSocket(url, protocols, { headers: headersOf(reqMsg.headers), handshakeTimeout: 15_000, maxPayload: 16 * 1024 * 1024 });
      } catch (e) {
        return fail(`ws-proxy: ${e.message}`);
      }
      upstream.on('open', () => {
        opened = true;
        client.send(JSON.stringify({ type: 'open', protocol: upstream.protocol || '' }));
        for (const [d, b] of pending.splice(0)) upstream.send(d, { binary: b });
      });
      upstream.on('unexpected-response', (_r, res) => {
        const headers = {};
        for (const k of ['content-type', 'cf-mitigated', 'cf-ray', 'request-id', 'x-request-id', 'retry-after']) if (res.headers[k] !== undefined) headers[k] = String(res.headers[k]);
        res.resume();
        try { client.send(JSON.stringify({ type: 'unexpected-response', status: res.statusCode || 0, statusText: res.statusMessage || '', headers })); } catch { /* gone */ }
        upstream.terminate?.();
        closeWith(client, 1000);
      });
      upstream.on('message', (d, b) => { if (client.readyState === WebSocket.OPEN) client.send(d, { binary: b }); });
      upstream.on('error', (e) => { if (!opened) fail(`ws-proxy: ${e.message}`); });
      upstream.on('close', (code, reason) => {
        if (opened && client.readyState === WebSocket.OPEN) closeWith(client, code, String(reason || ''));
      });
    });
    client.on('close', (code, reason) => {
      clearTimeout(hello);
      live.delete(client);
      release();
      if (upstream && upstream.readyState === WebSocket.OPEN) closeWith(upstream, code, String(reason || ''));
      else upstream?.terminate();
      if (target) log(`[ws-proxy] ${ip} ${target} closed ${code} ms=${Date.now() - started}`);
    });
    client.on('error', () => upstream?.terminate());
  }

  return {
    handleUpgrade,
    stats: () => ({ connections: live.size }),
    close() { for (const ws of live) ws.terminate(); wss.close(); },
  };
}

// --- HTTP server ---
const TCP_RELAY_CONFIG = tcpRelayConfigFromEnv();
const tcpRelay = TCP_RELAY_CONFIG.enabled ? createTcpRelay(TCP_RELAY_CONFIG) : null;
const wsProxy = createWsProxy();

const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;

  const browse = browseConfigFor(req.headers.host);
  if (appLabelOf(req.headers.host, browse)) return handleAppHost(req, res, browse);
  if (browseKeyOf(req.headers.host, browse)) return handleBrowseHost(req, res, browse);
  // Guests (docs/research/GUEST_PROFILE.md): what a guest may not ask of this server
  const guests = guestConfigFor(req.headers.host);
  const guest = guestOfRequest(req, guests);
  if (pathname === '/guest/config.json') {
    const own = guest?.via === 'host' ? guest : null;
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...guestHeaders(own) });
    return res.end(JSON.stringify(guests
      ? { origin: guests.template, ...(own ? { guest: { name: own.name, ephemeral: own.ephemeral, noNetwork: own.noNetwork }, enforced: true } : {}) }
      : { origin: null }));
  }
  const refusal = guestRefusal(guest, req.method, pathname);
  if (refusal) {
    res.writeHead(403, { 'content-type': 'application/json', ...corsHeaders(req.headers['origin'], req.headers['access-control-request-headers']), ...guestHeaders(guest) });
    return res.end(JSON.stringify({ error: 'guest', reason: refusal }));
  }
  if (pathname === '/apps/config.json') {
    // Where app pages live (src/apps/frame.ts). None for a guest without network: its
    // Content-Security-Policy allows no frame of another origin, and it holds nothing to protect
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...guestHeaders(guest?.via === 'host' ? guest : null) });
    return res.end(JSON.stringify({ origin: browse && !guest?.noNetwork ? `${browse.scheme}://{app}.${browse.suffix}` : null }));
  }
  if (pathname === '/browse/config.json') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    // The Browser app is off in a guest: browse origins are shared by every app origin
    return res.end(JSON.stringify(browse && !guest ? { origin: browse.template, app: appOriginOf(req, browse), ...(BROWSE_SERVER_FETCH ? { serverFetch: true } : {}) } : { origin: null }));
  }
  if (pathname === '/browse/fetch' && BROWSE_SERVER_FETCH) {
    return handleBrowseFetch(req, res);
  }

  if (pathname === '/tcp/token' && tcpRelay) {
    return tcpRelay.handleToken(req, res);
  }

  // Seed sharing, before the API proxy (which would take /api/seed for an unknown target)
  if (pathname === '/api/seed' || pathname.startsWith('/api/seed/')) {
    return handleSeed(req, res, pathname);
  }
  if (pathname.startsWith('/api/')) {
    return handleProxy(req, res, pathname.slice(5));
  }
  if (pathname.startsWith('/unkernel/')) {
    return handleUnkernel(req, res, pathname.slice('/unkernel/'.length));
  }
  if (pathname.startsWith('/claude-releases/')) {
    return handleClaudeReleases(req, res, pathname.slice('/claude-releases/'.length));
  }
  // A layout built offline (scripts/claude-vm/pack-layout.mjs). Absent: the page transforms the release itself.
  if (pathname.startsWith('/claude-vm-layout/')) {
    return handleClaudeVmLayout(req, res, pathname.slice('/claude-vm-layout/'.length));
  }
  if (pathname.startsWith('/pyodide/v')) {
    // (only the shape of a distribution file: /pyodide/<repo> stays a repository link)
    const what = pyodideRequest(pathname);
    if (what) return pyodideMirror.handle(req, res, what, { ...isolationHeaders(), ...guestHeaders(guest) });
  }
  if (pathname.startsWith('/debian/pool/')) {
    // The GUI apps' .debs (src/gui/apps.ts fetches debian/<Filename>): the same mirror
    return handleDebianMirror(req, res, 'deb.debian.org/debian' + pathname.slice('/debian'.length));
  }
  // Git CORS proxy: /git-proxy/github.com/... or /git-proxy/https://github.com/...
  // isomorphic-git strips the protocol, sending just "github.com/..." as the path.
  // nginx merge_slashes may also collapse "https://" to "https:/".
  if (pathname.startsWith('/git-proxy/')) {
    let targetUrl = req.url.slice('/git-proxy/'.length);
    // Restore protocol if missing (isomorphic-git strips it)
    if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://') && !targetUrl.startsWith('https:/')) {
      targetUrl = 'https://' + targetUrl;
    }
    // Fix nginx merge_slashes: https:/ → https://
    targetUrl = targetUrl.replace(/^(https?:\/)([^/])/, '$1/$2');
    return handleGitProxy(req, res, targetUrl);
  }
  if (pathname === '/oauth/callback') {
    return handleOAuthCallback(req, res);
  }
  if (pathname.startsWith('/debian/mirror/')) {
    return handleDebianMirror(req, res, pathname.slice('/debian/mirror/'.length));
  }
  if (pathname === '/debian/layers/set') {
    // (always answered, so a tab never takes the app shell for a layer)
    return packageLayers.handle(req, res, new URL(req.url, 'http://localhost'));
  }
  if (pathname.startsWith('/debian/layers/') && DEBIAN_LAYERS) {
    return handleDebianLayers(req, res, pathname.slice('/debian/layers/'.length));
  }
  if (pathname === '/health') {
    res.writeHead(200);
    return res.end('ok');
  }
  if (pathname === '/show') {
    res.writeHead(301, { location: '/about' });
    return res.end();
  }
  if (pathname === '/offer' || pathname.startsWith('/offer/') || pathname.startsWith('/answer/')) {
    return signaling.handle(req, res, pathname, corsHeaders(req.headers['origin'], req.headers['access-control-request-headers']));
  }
  if (pathname.startsWith('/relay/')) {
    const cors = corsHeaders(req.headers['origin'], req.headers['access-control-request-headers']);
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    return remoteRelay.handle(req, res, pathname, cors);
  }
  // /s/:id falls through to handleStatic which SPA-fallbacks to index.html
  return handleStatic(req, res, guest, guests);
});

// --- WebSocket relay ---
// Upgrades are routed by path here. (ws's own `path` option only matches exact
// strings, so the old regex path rejected every channel handshake with 400.)
const CHANNEL_PATH = /^\/channel\/[a-f0-9]{1,64}$/;
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (appLabelOf(req.headers.host, browseConfigFor(req.headers.host))) return rejectUpgrade(socket, 404, 'Not found');
  if (browseKeyOf(req.headers.host, browseConfigFor(req.headers.host))) return rejectUpgrade(socket, 404, 'Not found');
  if (guestOfRequest(req)?.noNetwork) return rejectUpgrade(socket, 403, 'This guest has no network');
  if (CHANNEL_PATH.test(pathname)) {
    return wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  }
  if (pathname === '/tcp' && tcpRelay) return tcpRelay.handleUpgrade(req, socket, head);
  if (pathname === '/wisp' && tcpRelay) return tcpRelay.handleWispUpgrade(req, socket, head);
  if (pathname === WS_PROXY_PATH) return wsProxy.handleUpgrade(req, socket, head);
  rejectUpgrade(socket, 404, 'Not found');
});
const channels = new Map(); // channelId -> Set<WebSocket>
const rates = new WeakMap();

wss.on('connection', (ws, req) => {
  const channelId = new URL(req.url, 'http://localhost').pathname.slice(9); // "/channel/xxx" -> "xxx"
  if (!channels.has(channelId)) channels.set(channelId, new Set());
  const room = channels.get(channelId);
  room.add(ws);

  ws.on('message', (data) => {
    // Rate limit: 10 msgs/sec
    const now = Date.now();
    let r = rates.get(ws);
    if (!r || now > r.resetAt) { r = { count: 0, resetAt: now + 1000 }; rates.set(ws, r); }
    if (++r.count > 10) return;

    const msg = typeof data === 'string' ? data : data.toString();
    if (msg.length > 16384) return;

    for (const peer of room) {
      if (peer !== ws && peer.readyState === 1) {
        try { peer.send(msg); } catch { room.delete(peer); }
      }
    }
  });

  ws.on('close', () => {
    room.delete(ws);
    if (room.size === 0) channels.delete(channelId);
  });
});

// import.meta.url is the resolved path, so resolve argv[1] too: tabcomputer.com
// starts this through a `current -> releases/<sha>` symlink.
function isMainModule(arg) {
  if (!arg) return false;
  try { return import.meta.url === pathToFileURL(realpathSync(arg)).href; } catch { return false; }
}
const isDirectRun = isMainModule(process.argv[1]);

if (isDirectRun) {
  server.listen(PORT, () => {
    console.log(`Shiro server listening on :${server.address().port}`); // the real one when PORT=0
    if (tcpRelay) console.log(`[tcp] relay enabled at /tcp, ports ${TCP_RELAY_CONFIG.ports.join(',')}, origins ${TCP_RELAY_CONFIG.allowedOrigins.join(',')}`);
  });
}
