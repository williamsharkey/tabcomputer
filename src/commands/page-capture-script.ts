/**
 * The capture script a preview document gets before its own scripts (#185): it keeps the
 * page's console output, uncaught errors, unhandled rejections, failed resource loads and
 * fetch/XHR calls in `window.__tcCapture`, which `page console|errors|network` read
 * (src/commands/page-capture.ts). Injected next to the stream bridge by
 * preview-sw-host.ts (and serve.ts's srcdoc path); `page` installs it late into a preview
 * loaded without it. Plain ES5 in a string: it runs in the app's realm, not ours.
 */
export const CAPTURE_SCRIPT_BODY = `(function () {
  if (window.__tcCapture) return;
  var MAX = 500, E = [];
  var cap = window.__tcCapture = { entries: E, dropped: 0, errors: 0, clearedAt: 0, late: false, since: performance.now() };
  function push(e) {
    e.t = performance.now();
    if (e.k === 'error' || e.k === 'rejection' || e.k === 'resource' || (e.k === 'console' && e.level === 'error')) cap.errors++;
    if (e.text) e.text = String(e.text).slice(0, 4000);
    if (e.url) e.url = String(e.url).slice(0, 4000);
    if (E.length >= MAX) { E.shift(); cap.dropped++; }
    E.push(e);
  }
  function fmt(a) {
    try {
      if (a instanceof Error) return a.stack || String(a);
      if (typeof a === 'object' && a !== null) return JSON.stringify(a).slice(0, 2000);
      return String(a);
    } catch (_) { return String(a); }
  }
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (l) {
    var o = console[l];
    if (typeof o !== 'function') return;
    console[l] = function () {
      try { push({ k: 'console', level: l, text: Array.prototype.map.call(arguments, fmt).join(' ').slice(0, 4000) }); } catch (_) {}
      return o.apply(this, arguments);
    };
  });
  window.addEventListener('error', function (ev) {
    var t = ev.target;
    if (t && t !== window && (t.src || t.href)) {
      push({ k: 'resource', level: 'error', text: 'failed to load ' + String(t.tagName || '').toLowerCase() + ' ' + (t.src || t.href) });
      return;
    }
    push({ k: 'error', level: 'error', text: (ev.error && ev.error.stack) || ev.message || 'error', where: ev.filename ? ev.filename + ':' + ev.lineno + ':' + ev.colno : '' });
  }, true);
  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev.reason;
    push({ k: 'rejection', level: 'error', text: 'Unhandled rejection: ' + ((r && r.stack) || fmt(r)) });
  });
  var of = window.fetch;
  if (typeof of === 'function') {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || String(input);
      var m = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var s = performance.now();
      return of.apply(this, arguments).then(function (r) {
        push({ k: 'net', via: 'fetch', level: r.ok ? 'info' : 'warn', method: m, url: url, status: r.status, ms: Math.round(performance.now() - s) });
        return r;
      }, function (err) {
        push({ k: 'net', via: 'fetch', level: 'error', method: m, url: url, status: 0, ms: Math.round(performance.now() - s), text: String(err) });
        throw err;
      });
    };
  }
  var X = window.XMLHttpRequest;
  if (X && X.prototype) {
    var oo = X.prototype.open, os = X.prototype.send;
    X.prototype.open = function (m, u) { this.__tc = { m: String(m).toUpperCase(), u: String(u) }; return oo.apply(this, arguments); };
    X.prototype.send = function () {
      var x = this, s = performance.now();
      x.addEventListener('loadend', function () {
        var i = x.__tc || {};
        push({ k: 'net', via: 'xhr', level: x.status === 0 ? 'error' : x.status >= 400 ? 'warn' : 'info', method: i.m, url: i.u, status: x.status, ms: Math.round(performance.now() - s) });
      }, { once: true });
      return os.apply(this, arguments);
    };
  }
})();`;

/** The script element for an HTML document's <head> */
export function captureScriptTag(): string {
  return `<script>${CAPTURE_SCRIPT_BODY}</script>`;
}
