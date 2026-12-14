/**
 * page — Interact with served app iframes
 *
 * Usage:
 *   page click #selector         Click an element
 *   page input #selector "val"   Set an input's value (fires input+change events)
 *   page text [#selector]        Get text content (defaults to body)
 *   page html [#selector]        Get innerHTML
 *   page attr #selector name     Get an attribute value
 *   page eval "code"             Eval JS in the iframe context
 *   page title                   Get document.title
 *   page wait #selector [ms]     Wait for element to appear (default 3000ms)
 *   page shot [file.png] [#sel]  PNG of the preview (src/commands/page-shot.ts)
 *   page snap [selector]         Accessibility-style tree with refs (src/commands/page-snap.ts)
 *
 * A target is a CSS selector, a ref from the last snap (e3), text=Add or
 * role=button[name="Add"]; actions wait up to 2 s (--timeout MS) for it.
 *
 * Port targeting (when multiple servers are open):
 *   page :8080 click #btn        Target a specific port
 *
 * If only one server window is open, it's used automatically.
 * Also checks the become-mode iframe.
 */

import { Command } from './index';
import { captureOf, lateNote, consoleText, errorsText, networkText, clearCapture, errorCount, lastErrors } from './page-capture';
import { locate, snapshot } from './page-snap';

const USAGE = `Usage: page [:port] <action> [selector] [value]

Interact with a served app's window (serve <dir> <port>, then serve open <port>).

Actions:
  click <selector>          Click an element
  input <selector> <value>  Set an input's value (fires input and change events)
  text [selector]           Text content (default: body)
  html [selector]           innerHTML (default: body)
  attr <selector> <name>    An attribute's value
  eval <code>               Run JavaScript in the app's window
  title                     document.title
  wait <selector> [ms]      Wait for an element to appear (default 3000 ms)
  goto /path | reload       Navigate a served preview or reload the current route
  run [steps.js|-]          Run trusted JS from a file or stdin. Await each helper:
                            click(s), fill(s,v), text(s), waitFor(s), expect(s,textOrRegex),
                            snap(s?), shot(file?,s?), goto(path), reload()
  shot [file.png] [--selector S] [--full] [--scale N] [--allow-blank]
                            A PNG of what the preview shows (default /tmp/page-PORT.png):
                            the viewport, the whole page (--full) or one element
  console [--level L]       What the page logged, and its errors (L: debug log info warn error)
  errors                    Uncaught errors, unhandled rejections, failed loads, console.error
  network [--failed]        Requests since the page loaded: method, status, time, size, path
  clear                     Later console/errors/network start from now
  snap [selector] [--max N] The page as a tree of roles and names, with refs (e1, e2, ...)

:port picks the server window when more than one is open (page :8080 click #btn).

A <selector> is a CSS selector, a ref from the last snap (e3), text=Add (visible text) or
role=button[name="Add"]. Actions wait up to 2 s for it to show up (--timeout MS);
click and input also wait for it to be visible and enabled.
`;

/** Find the target iframe, optionally by port */
function findIframe(port?: number): HTMLIFrameElement | null {
  // Check become-mode iframe first
  const becomeContainer = document.getElementById('become-container');
  if (becomeContainer) {
    const becomeIframe = becomeContainer.querySelector('iframe');
    if (becomeIframe) {
      if (!port) return becomeIframe;
      // If port specified, check if it matches
      const vp = becomeIframe.getAttribute('data-virtual-port');
      if (vp && parseInt(vp, 10) === port) return becomeIframe;
    }
  }

  // Find all server window iframes. On the desktop, `serve open` leaves a
  // hidden, empty iframe tagged with the same port before the window's own,
  // so prefer the ones that are rendered.
  const tagged = Array.from(document.querySelectorAll('[data-virtual-port]')) as HTMLIFrameElement[];
  const shown = tagged.filter(el => typeof el.getClientRects === 'function' && el.getClientRects().length > 0);
  const all = shown.length ? shown : tagged;

  if (port) {
    const matches = (list: HTMLIFrameElement[]) => list.filter(el => parseInt(el.getAttribute('data-virtual-port')!, 10) === port);
    const m = matches(shown);
    return (m.length ? m : matches(tagged)).pop() || null;
  }

  if (all.length === 1) return all[0];
  if (all.length === 0) return null;

  // Multiple — can't auto-detect
  return null;
}

/** List open ports for error messages */
function listPorts(): number[] {
  const ports: number[] = [];
  document.querySelectorAll('[data-virtual-port]').forEach(el => {
    ports.push(parseInt(el.getAttribute('data-virtual-port')!, 10));
  });
  return ports;
}

/**
 * The iframe for `port` and its document once the served page has loaded. Right after
 * `serve open` the window's iframe exists but still holds the initial about:blank (an empty
 * document, not null), so reading it then gave empty text and "element not found". Waits up to
 * `timeoutMs` for the window, then for a document that isn't about:blank and has parsed.
 */
async function loadedFrame(port: number | undefined, timeoutMs = 5000):
  Promise<{ iframe: HTMLIFrameElement; doc: Document } | { error: 'none' | 'loading' }> {
  const start = Date.now();
  let iframe = findIframe(port);
  while (!iframe && Date.now() - start < 1000) {
    await new Promise(r => setTimeout(r, 50));
    iframe = findIframe(port);
  }
  if (!iframe) return { error: 'none' };
  for (;;) {
    const doc = iframe.contentDocument;
    // Still the first about:blank while the iframe's src or srcdoc loads (a document written
    // in place, with neither attribute, is the page itself)
    const src = iframe.getAttribute('src');
    const pending = doc?.URL === 'about:blank' && ((!!src && src !== 'about:blank') || iframe.hasAttribute('srcdoc'));
    if (doc && !pending && doc.readyState !== 'loading') return { iframe, doc };
    if (Date.now() - start >= timeoutMs) return { error: 'loading' };
    await new Promise(r => setTimeout(r, 50));
  }
}

/** loadedFrame's failure as page's own messages */
function frameError(ctx: { stderr: string }, port: number | undefined, error: 'none' | 'loading'): number {
  if (error === 'none') return noIframe(ctx, port);
  ctx.stderr += `the page${port ? ` on port ${port}` : ''} has not loaded yet (still about:blank after 5 s)\n`;
  return 1;
}

export const pageCmd: Command = {
  name: 'page',
  description: 'Interact with a served app (click, input, text, eval, etc.)',
  async exec(ctx) {
    const raw = ctx.args.slice();

    // Parse optional :port or bare port prefix
    let port: number | undefined;
    if (raw.length && /^:\d+$/.test(raw[0])) {
      port = parseInt(raw[0].slice(1), 10);
      raw.shift();
    } else if (raw.length && /^\d+$/.test(raw[0])) {
      port = parseInt(raw[0], 10);
      raw.shift();
    }

    let timeoutMs: number | undefined;
    const ti = raw.findIndex(a => a === '--timeout' || a.startsWith('--timeout='));
    if (ti >= 0) {
      const v = raw[ti].includes('=') ? raw[ti].slice(10) : raw[ti + 1];
      const n = Number(v);
      if (!v || !Number.isFinite(n) || n < 0) { ctx.stderr += 'page: --timeout needs milliseconds\n'; return 2; }
      timeoutMs = n;
      raw.splice(ti, raw[ti].includes('=') ? 1 : 2);
    }

    const action = raw[0]?.toLowerCase();
    if (action === '--help' || action === '-h' || action === 'help') {
      ctx.stdout += USAGE;
      return 0;
    }
    if (!action) {
      ctx.stderr += USAGE;
      return 1;
    }

    if (action === 'run') {
      if (raw.length > 2) { ctx.stderr += 'usage: page run [steps.js|-]\n'; return 2; }
      const { runSteps } = await import('./page-run');
      const f = await loadedFrame(port);
      if ('error' in f) return frameError(ctx, port, f.error);
      const p = port ?? Number(f.iframe.dataset.virtualPort);
      return runSteps(ctx, raw[1] || '-', async (args, ms) => {
        const child = { ...ctx, stdout: '', stderr: '',
          args: [...(p ? [`:${p}`] : []), '--timeout', String(ms ?? timeoutMs ?? 2000), ...args] };
        if (await pageCmd.exec(child)) throw new Error(child.stderr.trim() || args[0] + ' failed');
        ctx.stderr += child.stderr;
        return child.stdout.replace(/\n$/, '');
      }, timeoutMs ?? 2000);
    }

    if (action === 'goto' || action === 'reload') {
      const f = await loadedFrame(port);
      if ('error' in f) return frameError(ctx, port, f.error);
      const p = port ?? Number(f.iframe.dataset.virtualPort);
      if (!p || raw.length !== (action === 'goto' ? 2 : 1)) {
        ctx.stderr += 'usage: page :PORT goto /path | reload\n'; return 2;
      }
      try {
        const current = f.doc.URL.match(/\/__preview\/[^/]+\/\d+(\/.*)$/)?.[1] || f.iframe.dataset.virtualPath || '/';
        const base = new URL('https://preview.invalid/');
        const url = new URL(action === 'reload' ? current : raw[1], new URL(current, base));
        if (url.origin !== base.origin || url.username || url.password || url.pathname.startsWith('//')) throw new Error('use a path on the preview server');
        const path = url.pathname + url.search + url.hash;
        const ui = (await import('../preview-ui')).previewUI();
        if (ui && f.iframe.classList.contains('sd-preview-frame')) await ui.open(p, path);
        else {
          const { iframeServer } = await import('../iframe-server');
          const { injectIframeScripts } = await import('./serve');
          const response = await iframeServer.fetch(p, path);
          const body = response.body;
          const html = typeof body === 'string' ? body : body instanceof Uint8Array ? new TextDecoder().decode(body)
            : body instanceof ReadableStream ? await new Response(body).text() : JSON.stringify(body ?? '');
          f.iframe.dataset.virtualPath = path;
          f.iframe.srcdoc = injectIframeScripts(html, p);
          const end = Date.now() + (timeoutMs ?? 5000);
          while (f.iframe.contentDocument === f.doc) {
            if (Date.now() >= end) throw new Error('navigation timed out');
            await new Promise(r => setTimeout(r, 25));
          }
        }
        const next = await loadedFrame(p, timeoutMs);
        if ('error' in next) return frameError(ctx, p, next.error);
        ctx.stdout += path + '\n';
        return 0;
      } catch (e: any) { ctx.stderr += `page ${action}: ${e.message}\n`; return 1; }
    }

    // title doesn't need a selector
    if (action === 'title') {
      const f = await loadedFrame(port);
      if ('error' in f) return frameError(ctx, port, f.error);
      ctx.stdout += (f.doc.title || '') + '\n';
      return 0;
    }

    // eval takes the rest as code
    if (action === 'eval') {
      const code = raw.slice(1).join(' ');
      if (!code) { ctx.stderr += 'Usage: page eval "code"\n'; return 1; }
      const f = await loadedFrame(port);
      if ('error' in f) return frameError(ctx, port, f.error);
      const win = f.iframe.contentWindow;
      if (!win) { ctx.stderr += 'iframe not loaded\n'; return 1; }
      try {
        const result = (win as any).eval(code);
        if (result !== undefined) ctx.stdout += String(result) + '\n';
        return 0;
      } catch (e: any) {
        ctx.stderr += (e.message || String(e)) + '\n';
        return 1;
      }
    }

    const selector = raw[1];

    // wait for element to appear
    if (action === 'wait') {
      if (!selector) { ctx.stderr += 'Usage: page wait <selector> [timeout_ms]\n'; return 1; }
      const timeout = Number(raw[2] ?? timeoutMs ?? 3000);
      if (!Number.isFinite(timeout) || timeout < 0) { ctx.stderr += 'page wait: invalid timeout\n'; return 2; }
      const start = Date.now();
      const f = await loadedFrame(port, timeout);
      if ('error' in f) {
        if (f.error === 'none') return noIframe(ctx, port);
        ctx.stderr += `timeout: ${selector} not found after ${timeout}ms\n`;
        return 1;
      }
      try {
        // the iframe's document at each try, not the one first seen: a reload replaces it
        await locate(f.iframe, selector, { visible: false, timeoutMs: Math.max(0, timeout - (Date.now() - start)) });
        ctx.stdout += 'found\n';
        return 0;
      } catch (e: any) {
        if (!/^element not found/.test(e.message)) { ctx.stderr += `page: ${e.message}\n`; return 1; }
        ctx.stderr += `timeout: ${selector} not found after ${timeout}ms\n`;
        return 1;
      }
    }

    // snap: the page as roles, names and refs (page-snap.ts)
    if (action === 'snap') {
      let max = 300;
      let sel = '';
      const rest = raw.slice(1);
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '--max') {
          max = Number(rest[++i]);
          if (!Number.isInteger(max) || max < 1 || max > 10000) { ctx.stderr += 'page snap: --max needs a number\n'; return 2; }
        } else if (!sel) sel = rest[i];
        else { ctx.stderr += `page snap: unexpected argument ${rest[i]}\n`; return 2; }
      }
      const f = await loadedFrame(port);
      if ('error' in f) return frameError(ctx, port, f.error);
      let root: Element | null = f.doc.body;
      if (sel) {
        try { root = (await locate(f.iframe, sel, { timeoutMs })).el; } catch (e: any) { ctx.stderr += `${e.message}\n`; return 1; }
      }
      const r = snapshot(f.doc, root, max);
      ctx.stdout += (r.text || '(nothing visible)') + '\n';
      return 0;
    }

    // shot: a PNG of the preview (page-shot.ts), never a blank success
    if (action === 'shot') {
      let file = '';
      let sel = '';
      const opts: { full?: boolean; scale?: number; allowBlank?: boolean; target?: Element | null } = {};
      const rest = raw.slice(1);
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === '--selector') {
          if (sel || !rest[i + 1]) { ctx.stderr += 'page shot: supply one selector\n'; return 2; }
          sel = rest[++i];
        } else if (a === '--full') opts.full = true;
        else if (a === '--allow-blank') opts.allowBlank = true;
        else if (a === '--scale' || a.startsWith('--scale=')) {
          const v = a.includes('=') ? a.slice(8) : rest[++i];
          const n = Number(v);
          if (!v || !Number.isFinite(n) || n < 0.1 || n > 4) { ctx.stderr += 'page shot: --scale needs a number between 0.1 and 4\n'; return 2; }
          opts.scale = n;
        } else if (a.startsWith('--')) { ctx.stderr += `page shot: unknown option ${a}\n`; return 2; }
        else if (!file && /\.png$/i.test(a)) file = a;
        else if (!sel) sel = a;
        else { ctx.stderr += `page shot: unexpected argument ${a}\n`; return 2; }
      }
      const f = await loadedFrame(port);
      if ('error' in f) return frameError(ctx, port, f.error);
      if (sel) {
        try { opts.target = (await locate(f.iframe, sel, { timeoutMs })).el; }
        catch (e: any) { ctx.stderr += `page shot: ${e.message}\n`; return 1; }
      }
      const shownPort = port ?? (parseInt(f.iframe.getAttribute('data-virtual-port') || '', 10) || 'preview');
      const out = ctx.fs.resolvePath(file || `/tmp/page-${shownPort}.png`, ctx.cwd);
      const { capturePreview, ShotError } = await import('./page-shot');
      try {
        const r = await capturePreview(f.iframe, opts);
        await ctx.fs.writeFile(out, r.png);
        for (const w of r.warnings) ctx.stderr += `page shot: ${w}\n`;
        ctx.stdout += `${out} ${r.width}x${r.height} ${r.png.length} bytes\n`;
        return 0;
      } catch (e: any) {
        ctx.stderr += `page shot: ${e instanceof ShotError ? e.message : `failed: ${e?.message || e}`}\n`;
        return 1;
      }
    }

    // console / errors / network / clear: the capture buffer in the preview (page-capture.ts)
    if (action === 'console' || action === 'errors' || action === 'network' || action === 'clear') {
      const f = await loadedFrame(port);
      if ('error' in f) return frameError(ctx, port, f.error);
      const win = f.iframe.contentWindow;
      if (!win) { ctx.stderr += 'iframe not loaded\n'; return 1; }
      const { cap, installedNow } = captureOf(win);
      if (installedNow) ctx.stderr += lateNote();
      const rest = raw.slice(1);
      let text = '';
      if (action === 'console') {
        const li = rest.indexOf('--level');
        const level = li >= 0 ? rest[li + 1] : undefined;
        if (li >= 0 && !['debug', 'log', 'info', 'warn', 'error'].includes(level ?? '')) { ctx.stderr += 'page console: --level is one of debug log info warn error\n'; return 2; }
        text = consoleText(win, cap, level);
      } else if (action === 'errors') text = errorsText(win, cap);
      else if (action === 'network') text = networkText(win, cap, rest.includes('--failed'));
      else { clearCapture(win, cap); return 0; }
      if (text) ctx.stdout += text + '\n';
      return 0;
    }

    const validActions = ['click', 'input', 'text', 'html', 'attr'];
    if (!validActions.includes(action)) {
      ctx.stderr += `Unknown action: ${action}\n\n${USAGE}`;
      return 1;
    }

    // All remaining actions need a selector (except text/html which default to body)
    if (!selector && action !== 'text' && action !== 'html') {
      ctx.stderr += `Usage: page ${action} <selector>\n`;
      return 1;
    }

    const f = await loadedFrame(port);
    if ('error' in f) return frameError(ctx, port, f.error);

    // A ref, text=, role= or CSS (page-snap.ts locate), waited for; click and input need it usable
    let el: Element;
    if (!selector) el = f.doc.body;
    else {
      const act = action === 'click' || action === 'input';
      try {
        el = (await locate(f.iframe, selector, { visible: act, enabled: act, timeoutMs })).el;
      } catch (e: any) {
        ctx.stderr += `${e.message}\n`;
        return 1;
      }
    }

    // An action that makes the page throw says so (the capture buffer, when the page has one)
    const capWin = f.iframe.contentWindow as any;
    const before = capWin?.__tcCapture ? errorCount(capWin.__tcCapture) : -1;
    const reportErrors = async () => {
      if (before < 0) return;
      await new Promise(r => setTimeout(r, 50));
      const n = errorCount(capWin.__tcCapture) - before;
      if (n > 0) ctx.stderr += `page: ${n} new error${n > 1 ? 's' : ''} after ${action}:\n` + lastErrors(capWin, capWin.__tcCapture, Math.min(n, 3)).map(l => `  ${l}\n`).join('') + (n > 3 ? `  … (page errors)\n` : '');
    };

    switch (action) {
      case 'click':
        (el as HTMLElement).click();
        await reportErrors();
        return 0;

      case 'input': {
        const value = raw.slice(2).join(' ');
        const tag = el.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') {
          (el as any).value = value;
        } else {
          (el as HTMLElement).textContent = value;
        }
        // Fire input + change events so frameworks pick it up
        try {
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } catch {}
        await reportErrors();
        return 0;
      }

      case 'text':
        ctx.stdout += ((el as HTMLElement).innerText || '') + '\n';
        return 0;

      case 'html':
        ctx.stdout += (el as HTMLElement).innerHTML + '\n';
        return 0;

      case 'attr': {
        const attrName = raw[2];
        if (!attrName) { ctx.stderr += 'Usage: page attr <selector> <attribute>\n'; return 1; }
        const val = el.getAttribute(attrName);
        if (val === null) { ctx.stderr += `no attribute: ${attrName}\n`; return 1; }
        ctx.stdout += val + '\n';
        return 0;
      }

      default:
        return 1; // unreachable — validated above
    }
  },
};

function noIframe(ctx: { stderr: string }, port?: number): number {
  if (port) {
    ctx.stderr += `no open window for port ${port}\n`;
  } else {
    const ports = listPorts();
    if (ports.length === 0) {
      ctx.stderr += 'no server windows open — use "serve <dir> <port>" then "serve open <port>" first\n';
    } else {
      ctx.stderr += `multiple server windows open — specify port: page :${ports[0]} <action>\n`;
      ctx.stderr += `open ports: ${ports.join(', ')}\n`;
    }
  }
  return 1;
}
