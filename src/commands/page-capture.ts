/**
 * page console | errors | network | clear (#185): what a preview logged, threw and fetched.
 *
 * The preview document gets page-capture-script.ts before its own scripts (preview-sw-host.ts),
 * which buffers console output, errors, rejections, failed resource loads and fetch/XHR calls
 * in window.__tcCapture. A preview loaded without it (opened before this build, or a page that
 * replaced it) gets it installed when a page command first asks: from then on, said once on
 * stderr. Network also reads the frame's Resource Timing entries, which go back to the
 * navigation whether or not the script ran first.
 */
import { CAPTURE_SCRIPT_BODY } from './page-capture-script';

interface Entry {
  k: 'console' | 'error' | 'rejection' | 'resource' | 'net';
  level: string; t: number; text?: string; where?: string;
  via?: string; method?: string; url?: string; status?: number; ms?: number;
}
interface Capture { entries: Entry[]; dropped: number; errors?: number; clearedAt: number; late: boolean; since: number }

/** The frame's capture buffer, installing it now if the document doesn't have one (installedNow) */
export function captureOf(win: Window): { cap: Capture; installedNow: boolean } {
  const w = win as any;
  if (w.__tcCapture) return { cap: w.__tcCapture, installedNow: false };
  w.eval(CAPTURE_SCRIPT_BODY);
  const cap = w.__tcCapture as Capture;
  cap.late = true;
  return { cap, installedNow: true };
}

/** The note for a buffer that started late */
export function lateNote(): string {
  return `page: capturing from now on: this preview was loaded without the capture script, so earlier output isn't available (a preview opened after a reload of the tab has it from the start)\n`;
}

const sec = (ms: number) => `+${(ms / 1000).toFixed(3)}s`;

/** The preview's own path for a URL (without the origin and /__preview/<page>/<port>) */
function shortUrl(win: Window, url: string | undefined): string {
  if (!url) return '';
  try {
    const u = new URL(url, win.location.href);
    if (u.origin !== win.location.origin) return u.href;
    const m = /^\/__preview\/[^/]+\/\d+/.exec(win.location.pathname);
    const path = m && u.pathname.startsWith(m[0]) ? u.pathname.slice(m[0].length) || '/' : u.pathname;
    return path + u.search;
  } catch {
    return url;
  }
}

/** `text` with the preview's own origin and /__preview/<page>/<port> prefix taken out of URLs */
function stripBase(win: Window, text = ''): string {
  const m = /^\/__preview\/[^/]+\/\d+/.exec(win.location.pathname);
  const base = win.location.origin + (m ? m[0] : '');
  // stack frames of tabcomputer itself (a `page click` runs the page's handler on our stack)
  const ours = (l: string) => l.includes(`blob:${win.location.origin}`) || (l.includes(win.location.origin + '/') && !l.includes(base + '/'));
  return text.split('\n').filter((l, i) => i === 0 || !ours(l)).join('\n').split(base).join('');
}

/** Where an error happened, unless its stack already says */
function whereOf(win: Window, e: Entry): string {
  return e.where && !(e.text ?? '').includes('\n') ? ` (${shortUrl(win, e.where)})` : '';
}

/** First line, plus up to 3 more of a stack, indented */
function body(text = '', more = 3): string {
  const lines = text.split('\n').map(l => l.trimEnd()).filter(Boolean);
  const rest = lines.slice(1, 1 + more).map(l => `\n        ${l.trim()}`).join('');
  return (lines[0] ?? '') + rest + (lines.length > 1 + more ? `\n        … ${lines.length - 1 - more} more` : '');
}

function visible(cap: Capture): Entry[] {
  return cap.entries.filter(e => e.t >= cap.clearedAt);
}

const isError = (e: Entry) => e.k === 'error' || e.k === 'rejection' || e.k === 'resource' || (e.k === 'console' && e.level === 'error');

/** `page console`: console output and errors, in order */
export function consoleText(win: Window, cap: Capture, level?: string): string {
  const order = ['debug', 'log', 'info', 'warn', 'error'];
  const min = level ? order.indexOf(level) : -1;
  const out = visible(cap).filter(e => e.k !== 'net').filter(e => {
    if (min < 0) return true;
    return order.indexOf(e.k === 'console' ? e.level : 'error') >= min;
  }).map(e => `${sec(e.t)} ${(e.k === 'console' ? e.level : e.k).padEnd(9)} ${body(stripBase(win, e.text))}${whereOf(win, e)}`);
  return (cap.dropped ? `(${cap.dropped} earlier entries dropped)\n` : '') + out.join('\n');
}

/** `page errors`: uncaught errors, rejections, failed loads and console.error */
export function errorsText(win: Window, cap: Capture): string {
  return visible(cap).filter(isError)
    .map(e => `${sec(e.t)} ${(e.k === 'console' ? 'console' : e.k).padEnd(9)} ${body(stripBase(win, e.text), 6)}${whereOf(win, e)}`).join('\n');
}

/** Errors in the buffer: `page click` compares before and after */
export function errorCount(cap: Capture): number {
  return cap.errors ?? cap.entries.filter(isError).length;
}

/** The latest `n` errors, one line each */
export function lastErrors(win: Window, cap: Capture, n: number): string[] {
  return cap.entries.filter(isError).slice(-n).map(e => `${e.k === 'console' ? 'console.error' : e.k}: ${stripBase(win, e.text).split('\n')[0]}${e.where ? ` (${shortUrl(win, e.where)})` : ''}`);
}

interface NetRow { t: number; method: string; status: number; ms: number; size?: number; url: string; kind: string }

/** `page network`: Resource Timing (documents, scripts, styles, images: from the navigation on) and fetch/XHR calls */
export function networkText(win: Window, cap: Capture, failedOnly = false): string {
  const rows: NetRow[] = [];
  const perf = (win as any).performance as Performance;
  const timing = [...perf.getEntriesByType('navigation'), ...perf.getEntriesByType('resource')] as PerformanceResourceTiming[];
  for (const r of timing) {
    if (r.startTime < cap.clearedAt) continue;
    const kind = r.entryType === 'navigation' ? 'document' : r.initiatorType;
    // fetch/XHR come from the capture (method, failures) once it was there
    if ((kind === 'fetch' || kind === 'xmlhttprequest') && r.startTime >= cap.since) continue;
    rows.push({ t: r.startTime, method: 'GET', status: (r as any).responseStatus ?? 0, ms: r.duration, size: r.transferSize || r.encodedBodySize || undefined, url: r.name, kind });
  }
  for (const e of visible(cap)) {
    if (e.k !== 'net') continue;
    rows.push({ t: e.t - (e.ms ?? 0), method: e.method ?? 'GET', status: e.status ?? 0, ms: e.ms ?? 0, url: e.url ?? '', kind: e.via ?? 'fetch' });
  }
  rows.sort((a, b) => a.t - b.t);
  // Chrome keeps no Resource Timing for fetch/XHR answered by the preview's service worker,
  // so before a late capture they are unknown: say so rather than look complete
  const note = cap.late ? `(fetch/XHR before ${sec(cap.since)}, when capture started, aren't listed)\n` : '';
  const kb = (n?: number) => n === undefined ? '' : n < 1024 ? `${n}B` : `${(n / 1024).toFixed(1)}kB`;
  return note + rows
    .filter(r => !failedOnly || r.status === 0 || r.status >= 400)
    .map(r => `${sec(r.t)} ${r.method.padEnd(6)} ${String(r.status || 'ERR').padEnd(4)} ${`${Math.round(r.ms)}ms`.padStart(6)} ${kb(r.size).padStart(8)}  ${shortUrl(win, r.url)} (${r.kind})`)
    .join('\n');
}

/** `page clear`: later reads start from now */
export function clearCapture(win: Window, cap: Capture): void {
  cap.clearedAt = (win as any).performance.now();
  cap.entries.length = 0;
  cap.dropped = 0;
}
