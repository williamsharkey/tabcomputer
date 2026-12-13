import { Command, CommandContext } from './index';
import { iframeServer } from '../iframe-server';
import { CLAUDE_CODE_PKG } from '../claude-code-version';
import { activeProfile } from '../profile';
import { decodeBytes } from '../utils/byte-text';

/** Reason phrases for a status line when the response has none (HTTP/2 responses carry no statusText) */
const REASONS: Record<number, string> = {
  200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 206: 'Partial Content',
  301: 'Moved Permanently', 302: 'Found', 303: 'See Other', 304: 'Not Modified', 307: 'Temporary Redirect', 308: 'Permanent Redirect',
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 409: 'Conflict',
  410: 'Gone', 413: 'Payload Too Large', 415: 'Unsupported Media Type', 422: 'Unprocessable Entity', 429: 'Too Many Requests',
  500: 'Internal Server Error', 501: 'Not Implemented', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout',
};

/**
 * The status line curl prints for -i, -I and -v. A page's fetch() doesn't say which
 * HTTP version answered, so it says HTTP/1.1, the one every client parses
 * (`awk '{print $2}'` gets the code, as it does from a real curl).
 */
function statusLine(status: number, statusText: string): string {
  return `HTTP/1.1 ${status} ${statusText || REASONS[status] || ''}`.trimEnd();
}

/** Options that take a value, short and long, by their canonical long name */
const VALUE_OPTS: Record<string, string> = {
  '-X': 'request', '--request': 'request',
  '-H': 'header', '--header': 'header',
  '-d': 'data', '--data': 'data', '--data-ascii': 'data',
  '--data-raw': 'data-raw', '--data-binary': 'data-binary', '--data-urlencode': 'data-urlencode',
  '--json': 'json',
  '-o': 'output', '--output': 'output',
  '-u': 'user', '--user': 'user',
  '-m': 'max-time', '--max-time': 'max-time',
  '-A': 'user-agent', '--user-agent': 'user-agent',
  '-e': 'referer', '--referer': 'referer',
  '-b': 'cookie', '--cookie': 'cookie',
  '-w': 'write-out', '--write-out': 'write-out',
  '--url': 'url',
  // Accepted and ignored: a fetch from the page has no knob for them
  '--connect-timeout': 'ignore', '--retry': 'ignore', '--retry-delay': 'ignore', '--retry-max-time': 'ignore',
  '--max-redirs': 'ignore', '--limit-rate': 'ignore', '--proto': 'ignore', '--proto-redir': 'ignore',
  '--cacert': 'ignore', '--capath': 'ignore',
};

/** Options without a value */
const FLAG_OPTS: Record<string, string> = {
  '-I': 'head', '--head': 'head',
  '-i': 'include', '--include': 'include',
  '-O': 'remote-name', '--remote-name': 'remote-name',
  '-s': 'silent', '--silent': 'silent',
  '-S': 'show-error', '--show-error': 'show-error',
  '-f': 'fail', '--fail': 'fail', '--fail-with-body': 'fail-with-body',
  '-L': 'location', '--location': 'location',
  '-v': 'verbose', '--verbose': 'verbose',
  '-G': 'get', '--get': 'get',
  // Accepted and ignored: the browser decompresses, checks certificates and shows no meter
  '-k': 'ignore', '--insecure': 'ignore', '--compressed': 'ignore', '-#': 'ignore', '--progress-bar': 'ignore',
  '--no-progress-meter': 'ignore', '-N': 'ignore', '--no-buffer': 'ignore', '--http1.1': 'ignore', '--http2': 'ignore',
  '-4': 'ignore', '-6': 'ignore', '--ipv4': 'ignore', '--ipv6': 'ignore', '--globoff': 'ignore', '-g': 'ignore',
  '--retry-all-errors': 'ignore', '--retry-connrefused': 'ignore', '--create-dirs': 'ignore', '--tlsv1.2': 'ignore',
};

interface WriteOutVars {
  status: number; method: string; url: string; contentType: string; size: number; seconds: number; headerSize: number;
}

/** curl's -w: %{variable}, %% and the \n \t \r escapes */
export function formatWriteOut(fmt: string, v: WriteOutVars): string {
  const vars: Record<string, string> = {
    http_code: String(v.status).padStart(3, '0'), response_code: String(v.status).padStart(3, '0'),
    http_version: '1.1', method: v.method, url: v.url, url_effective: v.url,
    content_type: v.contentType, size_download: String(v.size), size_header: String(v.headerSize),
    time_total: v.seconds.toFixed(6), num_redirects: '0', exitcode: '0', errormsg: '',
  };
  return fmt
    .replace(/%\{([a-z_]+)\}|%%|\\([ntr\\])/g, (m, name, esc) => {
      if (name !== undefined) return name in vars ? vars[name] : '';
      if (m === '%%') return '%';
      return esc === 'n' ? '\n' : esc === 't' ? '\t' : esc === 'r' ? '\r' : '\\';
    });
}

export const fetchCmd: Command = {
  name: 'fetch',
  description: 'HTTP client (like curl)',
  async exec(ctx: CommandContext) {
    let method = '';
    let url = '';
    const dataParts: string[] = [];
    let jsonBody = false;
    let useGet = false;
    let headersOnly = false;
    let showHeaders = false;
    let outputFile = '';
    let remoteName = false;
    let silent = false;
    let showErrors = false;
    let failOnError = false;
    let failWithBody = false;
    let verbose = false;
    let followRedirects = true; // fetch follows by default, but we track for -L
    let maxTime = 0; // timeout in seconds
    let writeOut = '';
    const headers: Record<string, string> = {};
    const hasHeader = (name: string) => Object.keys(headers).some(k => k.toLowerCase() === name.toLowerCase());

    const unknown = (opt: string) => {
      ctx.stderr += `curl: option ${opt}: is unknown\ncurl: try 'curl --help' for more information\n`;
      return 2;
    };
    const missing = (opt: string) => {
      ctx.stderr += `curl: option ${opt}: requires parameter\ncurl: try 'curl --help' for more information\n`;
      return 2;
    };

    const readDataFile = async (name: string, keepNewlines: boolean) => {
      const text = name === '-' ? ctx.stdin
        : await ctx.fs.readFile(ctx.fs.resolvePath(name, ctx.cwd), 'utf8') as string;
      return keepNewlines ? text : text.replace(/[\r\n]/g, '');
    };

    const applyValue = async (opt: string, value: string) => {
      switch (VALUE_OPTS[opt]) {
        case 'request': method = value.toUpperCase(); break;
        case 'header': {
          const colonIdx = value.indexOf(':');
          if (colonIdx > 0) headers[value.slice(0, colonIdx).trim()] = value.slice(colonIdx + 1).trim();
          break;
        }
        case 'data': dataParts.push(value.startsWith('@') ? await readDataFile(value.slice(1), false) : value); break;
        case 'data-binary': dataParts.push(value.startsWith('@') ? await readDataFile(value.slice(1), true) : value); break;
        case 'data-raw': dataParts.push(value); break;
        case 'data-urlencode': {
          const eq = value.indexOf('=');
          dataParts.push(eq < 0 ? encodeURIComponent(value)
            : (eq > 0 ? value.slice(0, eq) + '=' : '') + encodeURIComponent(value.slice(eq + 1)));
          break;
        }
        case 'json':
          dataParts.push(value.startsWith('@') ? await readDataFile(value.slice(1), true) : value);
          jsonBody = true;
          break;
        case 'output': outputFile = value === '-' ? '' : value; break;
        case 'user': headers['Authorization'] = 'Basic ' + btoa(value); break;
        case 'max-time': maxTime = parseFloat(value) || 0; break;
        case 'user-agent': headers['User-Agent'] = value; break;
        case 'referer': headers['Referer'] = value; break;
        case 'cookie': if (value.includes('=')) headers['Cookie'] = value; break;
        case 'write-out': writeOut = value.startsWith('@') ? await readDataFile(value.slice(1), true) : value; break;
        case 'url': url = value; break;
      }
    };

    const applyFlag = (opt: string) => {
      switch (FLAG_OPTS[opt]) {
        case 'head': headersOnly = true; break;
        case 'include': showHeaders = true; break;
        case 'remote-name': remoteName = true; break;
        case 'silent': silent = true; break;
        case 'show-error': showErrors = true; break;
        case 'fail': failOnError = true; break;
        case 'fail-with-body': failWithBody = true; break;
        case 'location': followRedirects = true; break;
        case 'verbose': verbose = true; break;
        case 'get': useGet = true; break;
      }
    };

    const args = ctx.args;
    if (args.includes('--help') || args.includes('-h')) {
      ctx.stdout = 'Usage: curl [options...] <url>\n' +
        ' -d, --data <data>          HTTP POST data (--data-raw, --data-binary, --data-urlencode)\n' +
        '     --json <data>          HTTP POST JSON\n' +
        ' -f, --fail                 Fail fast with no output on HTTP errors\n' +
        ' -G, --get                  Put the post data in the URL and use GET\n' +
        ' -H, --header <header>      Pass custom header(s) to server\n' +
        ' -i, --include              Include response headers in output\n' +
        ' -I, --head                 Show document info only\n' +
        ' -L, --location             Follow redirects (always on: the page\'s fetch follows them)\n' +
        ' -m, --max-time <seconds>   Maximum time allowed for transfer\n' +
        ' -o, --output <file>        Write to file instead of stdout\n' +
        ' -O, --remote-name          Write output to a file named as the remote file\n' +
        ' -s, --silent               Silent mode\n' +
        ' -S, --show-error           Show error even when -s is used\n' +
        ' -u, --user <user:password> Server user and password\n' +
        ' -A, --user-agent <name>    Send User-Agent <name> to server\n' +
        ' -v, --verbose              Show the request and response headers\n' +
        ' -w, --write-out <format>   Output FORMAT after completion (%{http_code}, ...)\n' +
        ' -X, --request <method>     Specify request method to use\n';
      return 0;
    }
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg.startsWith('--') && arg.length > 2) {
        const eq = arg.indexOf('=');
        const opt = eq > 0 ? arg.slice(0, eq) : arg;
        if (opt in VALUE_OPTS) {
          let value: string;
          if (eq > 0) value = arg.slice(eq + 1);
          else if (i + 1 < args.length) value = args[++i];
          else return missing(opt);
          await applyValue(opt, value);
        } else if (opt in FLAG_OPTS && eq < 0) {
          applyFlag(opt);
        } else {
          return unknown(opt);
        }
      } else if (arg.startsWith('-') && arg.length > 1) {
        // Short options, combined (-fsSL) or with the value attached (-XPOST, -o file, -sSo file)
        for (let j = 1; j < arg.length; j++) {
          const opt = '-' + arg[j];
          if (opt in VALUE_OPTS) {
            let value: string;
            if (j + 1 < arg.length) value = arg.slice(j + 1);
            else if (i + 1 < args.length) value = args[++i];
            else return missing(opt);
            await applyValue(opt, value);
            break;
          } else if (opt in FLAG_OPTS) {
            applyFlag(opt);
          } else {
            return unknown(opt);
          }
        }
      } else {
        url = arg;
      }
    }

    if (!url) {
      ctx.stderr = 'curl: no URL specified\n';
      return 2;
    }

    // Add protocol if missing
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    let body = '';
    if (dataParts.length) {
      const joined = dataParts.join('&');
      if (useGet) {
        url += (url.includes('?') ? '&' : '?') + joined;
      } else {
        body = jsonBody ? dataParts.join('') : joined;
        if (!method) method = 'POST';
        if (jsonBody) {
          if (!hasHeader('Content-Type')) headers['Content-Type'] = 'application/json';
          if (!hasHeader('Accept')) headers['Accept'] = 'application/json';
        } else if (!hasHeader('Content-Type')) {
          headers['Content-Type'] = 'application/x-www-form-urlencoded';
        }
      }
    }
    if (!method) method = headersOnly ? 'HEAD' : 'GET';

    // -O: save under the URL's last path segment
    if (remoteName && !outputFile) outputFile = decodeURIComponent(new URL(url).pathname.split('/').pop() || '') || 'index.html';

    // Intercept claude.ai/install.sh to return a script that runs npm install
    // (the profile's claudeInstallSh shim; off, the real installer runs)
    if (activeProfile().shims.claudeInstallSh && (url.replace(/^https?:\/\//, '').replace(/\/$/, '') === 'claude.ai/install.sh'
      || url === 'https://claude.ai/install.sh')) {
      const installScript = [
        '#!/bin/sh',
        'set -e',
        'echo "Installing Claude Code..."',
        `npm install -g ${CLAUDE_CODE_PKG}`,
        'echo ""',
        'echo "Claude Code installed successfully!"',
        'echo "Run: claude"',
        '',
      ].join('\n');
      if (outputFile) {
        const resolved = ctx.fs.resolvePath(outputFile, ctx.cwd);
        await ctx.fs.writeFile(resolved, installScript);
        ctx.stdout = '';
      } else {
        ctx.stdout = installScript;
      }
      return 0;
    }

    const started = Date.now();
    const verboseRequest = () => {
      if (!verbose) return;
      const u = new URL(url);
      let out = `> ${method} ${u.pathname}${u.search} HTTP/1.1\n> Host: ${u.host}\n`;
      for (const [k, v] of Object.entries(headers)) out += `> ${k}: ${v}\n`;
      ctx.stderr += out + '>\n';
    };

    /**
     * What every response gets, from the page's fetch() or an in-tab server: -f, -i/-I/-v
     * headers, the body as exact bytes (a tarball piped to tar arrives intact), -o and -w.
     */
    const finish = async (status: number, statusText: string, respHeaders: [string, string][], bodyBytes: () => Promise<Uint8Array>) => {
      const head = statusLine(status, statusText) + '\n' + respHeaders.map(([k, v]) => `${k}: ${v}\n`).join('') + '\n';
      if (verbose) ctx.stderr += head.split('\n').slice(0, -1).map(l => `< ${l}\n`).join('');

      if ((failOnError || failWithBody) && status >= 400) {
        if (!silent || showErrors) ctx.stderr += `curl: (22) The requested URL returned error: ${status}\n`;
        if (!failWithBody) return 22;
      }

      const bytes = headersOnly || method === 'HEAD' ? new Uint8Array(0) : await bodyBytes();
      const prefix = showHeaders || headersOnly ? head : '';
      const contentType = respHeaders.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
      const wo = writeOut ? formatWriteOut(writeOut, {
        status, method, url, contentType, size: bytes.length, headerSize: head.length, seconds: (Date.now() - started) / 1000,
      }) : '';

      if (outputFile) {
        // The file gets the body's bytes as they came, with nothing added
        const resolved = ctx.fs.resolvePath(outputFile, ctx.cwd);
        const h = new TextEncoder().encode(prefix);
        const data = new Uint8Array(h.length + bytes.length);
        data.set(h, 0);
        data.set(bytes, h.length);
        await ctx.fs.writeFile(resolved, data);
        ctx.stdout = wo;
      } else {
        // Byte-exact text (src/utils/byte-text.ts): pipes and redirections write back the same bytes.
        // A newline is added only for a terminal, so the prompt starts on its own line.
        let text = prefix + decodeBytes(bytes);
        if (ctx.stdoutIsTTY !== false && text && !text.endsWith('\n') && !wo) text += '\n';
        ctx.stdout = text + wo;
      }
      // Like curl, an HTTP error is not a failure without -f
      return failWithBody && status >= 400 ? 22 : 0;
    };

    try {
      // Route localhost requests through virtual iframe servers
      const localhostMatch = url.match(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::(\d+))?(\/.*)?$/);
      if (localhostMatch) {
        const port = parseInt(localhostMatch[1] || '80');
        const path = localhostMatch[2] || '/';
        if (iframeServer.isPortInUse(port)) {
          verboseRequest();
          const vResp = await iframeServer.fetch(port, path, { method, headers, body: body || undefined });
          return await finish(vResp.status || 200, vResp.statusText || '', Object.entries(vResp.headers || {}).map(([k, v]) => [k, String(v)]), async () => {
            const b = vResp.body;
            if (typeof b === 'string') return new TextEncoder().encode(b);
            if (b instanceof Uint8Array) return b;
            if (b instanceof ReadableStream) return new Uint8Array(await new Response(b as BodyInit).arrayBuffer());
            return new TextEncoder().encode(JSON.stringify(b));
          });
        }
      }

      const fetchOpts: RequestInit = {
        method,
        headers,
        redirect: followRedirects ? 'follow' : 'manual',
      };
      if (body && method !== 'GET' && method !== 'HEAD') fetchOpts.body = body;

      // Apply --max-time timeout
      let abortTimer: ReturnType<typeof setTimeout> | undefined;
      if (maxTime > 0) {
        const controller = new AbortController();
        fetchOpts.signal = controller.signal;
        abortTimer = setTimeout(() => controller.abort(), maxTime * 1000);
      }

      verboseRequest();
      let response: Response;
      try {
        try {
          response = await fetch(url, fetchOpts);
        } catch (e) {
          // "Failed to fetch": most often a site without CORS headers. A terminal's curl has no such rule: over the TCP relay
          const { relayAvailable, relayFetch } = await import('./relay-fetch');
          const crossOrigin = typeof location !== 'undefined' && /^https?:/.test(url) && new URL(url).origin !== location.origin;
          if (!(e instanceof TypeError) || !crossOrigin || !relayAvailable() || fetchOpts.signal?.aborted) throw e;
          response = await relayFetch(url, fetchOpts);
        }
      } finally {
        if (abortTimer) clearTimeout(abortTimer);
      }

      const respHeaders: [string, string][] = [];
      response.headers.forEach((value, key) => { respHeaders.push([key, value]); });
      return await finish(response.status, response.statusText, respHeaders, async () => new Uint8Array(await response.arrayBuffer()));
    } catch (e: any) {
      if (!silent || showErrors) {
        ctx.stderr += `curl: ${e.message}\n`;
      }
      return 1;
    }
  },
};

// Alias curl -> fetch
export const curlCmd: Command = {
  name: 'curl',
  description: 'HTTP client (alias for fetch)',
  exec: fetchCmd.exec,
};
