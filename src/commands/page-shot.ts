/**
 * page shot: a PNG of a served preview, drawn from its own DOM (src/commands/page.ts).
 *
 * The preview iframe is same-origin, so its live DOM is cloned with each element's
 * computed style inlined (only what differs from the tag's default), form state, canvases
 * and images carried over as data: URLs, then drawn through an SVG <foreignObject> onto a
 * canvas. That is how html-to-image and modern-screenshot work; getDisplayMedia would ask
 * the person for permission on every shot, which an agent can't use.
 *
 * It never reports success for a blank image: when every pixel of the result is one colour
 * it fails, and says whether the page had content (then the drawing failed) or none.
 * What it can't draw (cross-origin images, nested iframes, closed shadow roots, ...) is
 * listed as warnings rather than silently missing.
 */

export interface ShotOptions {
  /** The whole document, not just the visible viewport */
  full?: boolean;
  /** Only this element's box */
  target?: Element | null;
  /** Device pixels per CSS pixel (default 1) */
  scale?: number;
  /** Save even when the result is a single colour */
  allowBlank?: boolean;
}

export interface ShotResult { png: Uint8Array; width: number; height: number; warnings: string[] }

/** A capture that can't be made: the message says why, for the person or agent who asked */
export class ShotError extends Error {}

/** Chrome's canvas area limit is ~268 M pixels; stay well under it */
const MAX_PIXELS = 64 * 1024 * 1024;
const MAX_ELEMENTS = 30_000;
const MAX_INLINE_BYTES = 32 * 1024 * 1024;
const PSEUDOS = ['::before', '::after'] as const;
const DROP = new Set(['SCRIPT', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'STYLE', 'META', 'BASE']);

/** Default computed styles per tag, from a blank same-origin document (kept for the page's lifetime) */
const defaultsCache = new Map<string, Map<string, string>>();

function defaultsFor(sandbox: Document, tag: string): Map<string, string> {
  const key = tag.toLowerCase();
  let m = defaultsCache.get(key);
  if (m) return m;
  const el = key === 'html' ? sandbox.documentElement
    : key === 'body' ? sandbox.body
    : sandbox.body.appendChild(sandbox.createElement(key));
  const cs = sandbox.defaultView!.getComputedStyle(el);
  m = new Map();
  for (let i = 0; i < cs.length; i++) m.set(cs[i], cs.getPropertyValue(cs[i]));
  if (el !== sandbox.documentElement && el !== sandbox.body) el.remove();
  defaultsCache.set(key, m);
  return m;
}

/** The style properties of `cs` that differ from `def`, as a declaration list */
function diffStyle(cs: CSSStyleDeclaration, def: Map<string, string>, skip?: Set<string>): string {
  let css = '';
  for (let i = 0; i < cs.length; i++) {
    const p = cs[i];
    if (skip?.has(p)) continue;
    const v = cs.getPropertyValue(p);
    if (def.get(p) !== v) css += `${p}:${v}${cs.getPropertyPriority(p) ? ' !important' : ''};`;
  }
  return css;
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Fetches resources from the preview's own realm (its service worker serves them) as data: URLs */
class Inliner {
  private cache = new Map<string, Promise<string | null>>();
  private total = 0;
  constructor(private win: Window, private warn: (w: string) => void) {}

  get(url: string): Promise<string | null> {
    if (url.startsWith('data:')) return Promise.resolve(url);
    let p = this.cache.get(url);
    if (!p) {
      p = (async () => {
        try {
          const r = await (this.win as any).fetch(url, { signal: AbortSignal.timeout(10_000) });
          if (!r.ok) { this.warn(`not drawn: ${url} (HTTP ${r.status})`); return null; }
          const bytes = new Uint8Array(await r.arrayBuffer());
          this.total += bytes.length;
          if (this.total > MAX_INLINE_BYTES) { this.warn(`not drawn: ${url} (the page's images and fonts exceed ${MAX_INLINE_BYTES >> 20} MB)`); return null; }
          const type = (r.headers.get('content-type') || 'application/octet-stream').split(';')[0];
          return `data:${type};base64,${bytesToBase64(bytes)}`;
        } catch (error) {
          let origin = url;
          try { origin = new URL(url).origin; } catch { /* as is */ }
          this.warn(`not drawn: an image or font from ${origin} (${error instanceof Error && error.name === 'TimeoutError' ? 'request timed out' : 'the resource could not be read'})`);
          return null;
        }
      })();
      this.cache.set(url, p);
    }
    return p;
  }

  /** `css` with every url(...) replaced by its data: URL (or none) */
  async inlineUrls(css: string, base: string): Promise<string> {
    const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
    const found = [...css.matchAll(re)];
    if (!found.length) return css;
    const urls = await Promise.all(found.map(async (m) => {
      let abs = m[2];
      try { abs = new URL(m[2], base).href; } catch { /* as is */ }
      return this.get(abs);
    }));
    let i = 0;
    return css.replace(re, () => { const d = urls[i++]; return d ? `url("${d}")` : 'none'; });
  }
}

/** A blank same-origin document to read default styles from (removed after the shot) */
function makeSandbox(): HTMLIFrameElement {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.tabIndex = -1;
  f.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;visibility:hidden;pointer-events:none';
  document.body.appendChild(f);
  const d = f.contentDocument!;
  d.open();
  d.write('<!DOCTYPE html><html><head></head><body></body></html>');
  d.close();
  return f;
}

function checkEnvironment(): void {
  let ok = typeof document !== 'undefined' && typeof Image !== 'undefined' && typeof XMLSerializer !== 'undefined';
  if (ok) {
    try { ok = !!document.createElement('canvas').getContext('2d'); } catch { ok = false; }
  }
  if (!ok) throw new ShotError('page shot needs a browser with canvas and SVG images; this environment has none');
}

/** Draw the preview in `iframe` as a PNG */
export async function capturePreview(iframe: HTMLIFrameElement, opts: ShotOptions = {}): Promise<ShotResult> {
  checkEnvironment();
  let doc: Document | null = null;
  try { doc = iframe.contentDocument; } catch { /* cross-origin */ }
  const win = iframe.contentWindow;
  if (!doc || !win || !doc.documentElement) throw new ShotError('the preview is cross-origin or not loaded, and page shot can only draw a same-origin page');
  const root = doc.documentElement;
  const all = root.getElementsByTagName('*').length;
  if (all > MAX_ELEMENTS) throw new ShotError(`the page has ${all} elements, more than page shot draws (${MAX_ELEMENTS}); give a selector`);

  const warnings = new Set<string>();
  const warn = (w: string) => { warnings.add(w); };
  const scale = opts.scale ?? 1;
  if (!Number.isFinite(scale) || scale < 0.1 || scale > 4) throw new ShotError('scale must be between 0.1 and 4');

  // The document's size, and the area of it to keep
  // The visible content area, without the scrollbars (what a screenshot of the page shows)
  const viewW = root.clientWidth || win.innerWidth;
  const viewH = root.clientHeight || win.innerHeight;
  const docW = Math.max(root.scrollWidth, doc.body?.scrollWidth ?? 0, viewW);
  const docH = Math.max(root.scrollHeight, doc.body?.scrollHeight ?? 0, viewH);
  let x = win.scrollX, y = win.scrollY, w = viewW, h = viewH;
  if (opts.full) { x = 0; y = 0; w = docW; h = docH; }
  if (opts.target) {
    const r = opts.target.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) throw new ShotError('the element has no size (hidden, or empty)');
    x = r.left + win.scrollX; y = r.top + win.scrollY; w = r.width; h = r.height;
  }
  const outW = Math.max(1, Math.round(w * scale)), outH = Math.max(1, Math.round(h * scale));
  if (outW * outH > MAX_PIXELS) throw new ShotError(`the image would be ${outW}x${outH}, too large to draw; give a selector or a smaller --scale`);
  if (!viewW || !viewH) throw new ShotError('the preview window has no size (minimized or hidden)');

  const sandboxFrame = makeSandbox();
  try {
    const sandbox = sandboxFrame.contentDocument!;
    const inliner = new Inliner(win, warn);
    const clone = root.cloneNode(true) as HTMLElement;
    const styled: [HTMLElement, string][] = [];
    const drops: Element[] = [];
    const replacements: [Element, Element][] = [];
    let pseudoCss = '';
    let n = 0;

    // Walk the original and its clone together (cloneNode keeps the light DOM's shape)
    const walk = (orig: Element, copy: Element) => {
      if (DROP.has(orig.tagName)) { drops.push(copy); return; }
      const cs = win.getComputedStyle(orig);
      const def = defaultsFor(sandbox, orig.tagName);
      let css = diffStyle(cs, def);
      // position:fixed is relative to the viewport, which the drawing doesn't have: pin it where it shows now
      if (cs.position === 'fixed') {
        const r = orig.getBoundingClientRect();
        css += `position:absolute;left:${r.left + win.scrollX}px;top:${r.top + win.scrollY}px;right:auto;bottom:auto;box-sizing:border-box;width:${r.width}px;height:${r.height}px;`;
      }
      if (orig.scrollTop || orig.scrollLeft) {
        if (orig !== root && orig !== doc!.body) warn('an element scrolled inside the page is drawn scrolled to its top');
      }
      if ((orig as HTMLElement).shadowRoot) warn(`not drawn: the shadow DOM of <${orig.tagName.toLowerCase()}>`);
      styled.push([copy as HTMLElement, css]);

      for (const pseudo of PSEUDOS) {
        const ps = win.getComputedStyle(orig, pseudo);
        const content = ps.getPropertyValue('content');
        if (!content || content === 'none' || content === 'normal') continue;
        const cls = `tcshot-${++n}`;
        copy.classList.add(cls);
        pseudoCss += `.${cls}${pseudo}{${diffStyle(ps, def)}content:${content};}\n`;
      }

      switch (orig.tagName) {
        case 'IMG': {
          // clone.currentSrc is empty: preserve the responsive source the user actually sees.
          const current = (orig as HTMLImageElement).currentSrc;
          if (current) copy.setAttribute('src', current);
          break;
        }
        case 'INPUT': {
          const i = orig as HTMLInputElement;
          if (i.type === 'checkbox' || i.type === 'radio') {
            if (i.checked) copy.setAttribute('checked', ''); else copy.removeAttribute('checked');
          } else if (i.type !== 'file' && i.type !== 'password') copy.setAttribute('value', i.value);
          else if (i.type === 'password') copy.setAttribute('value', '•'.repeat(i.value.length));
          break;
        }
        case 'TEXTAREA': copy.textContent = (orig as HTMLTextAreaElement).value; break;
        case 'SELECT': {
          const opts2 = copy.querySelectorAll('option');
          (orig as HTMLSelectElement).querySelectorAll('option').forEach((o, k) => {
            if (o.selected) opts2[k]?.setAttribute('selected', ''); else opts2[k]?.removeAttribute('selected');
          });
          break;
        }
        case 'CANVAS': {
          const img = doc!.createElement('img');
          try {
            img.src = (orig as HTMLCanvasElement).toDataURL();
          } catch {
            warn('not drawn: a canvas with cross-origin content (the browser won\'t let it be read)');
          }
          replacements.push([copy, img]);
          styled[styled.length - 1][0] = img;
          break;
        }
        case 'VIDEO': {
          const v = orig as HTMLVideoElement;
          const img = doc!.createElement('img');
          try {
            const c = document.createElement('canvas');
            c.width = v.videoWidth; c.height = v.videoHeight;
            if (c.width && c.height) { c.getContext('2d')!.drawImage(v, 0, 0); img.src = c.toDataURL(); }
          } catch {
            warn('not drawn: a cross-origin video frame');
          }
          replacements.push([copy, img]);
          styled[styled.length - 1][0] = img;
          break;
        }
        case 'IFRAME': case 'FRAME': case 'OBJECT': case 'EMBED': {
          warn(`not drawn: a nested <${orig.tagName.toLowerCase()}> (shown as an empty box)`);
          const box = doc!.createElement('div');
          replacements.push([copy, box]);
          styled[styled.length - 1][0] = box;
          return;
        }
      }

      const oc = orig.children, cc = copy.children;
      for (let k = 0; k < oc.length; k++) if (cc[k]) walk(oc[k], cc[k]);
    };
    walk(root, clone);

    // Images: their bytes, from the page's realm
    const imgWork: Promise<void>[] = [];
    clone.querySelectorAll('img').forEach((img) => {
      const src = img.currentSrc || img.getAttribute('src') || '';
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img.removeAttribute('loading');
      if (!src || src.startsWith('data:')) return;
      let abs = src;
      try { abs = new URL(src, doc!.baseURI).href; } catch { /* as is */ }
      imgWork.push(inliner.get(abs).then((d) => { if (d) img.setAttribute('src', d); else img.removeAttribute('src'); }));
    });
    clone.querySelectorAll('picture source').forEach((s) => s.remove());
    // url(...) in computed styles (backgrounds, masks, list images) is absolute already
    const styleWork = styled.map(async ([el, css]) => {
      el.setAttribute('style', await inliner.inlineUrls(css, doc!.baseURI));
    });
    // Web fonts: their @font-face rules, with the font files inlined
    let fontCss = '';
    const fontWork = (async () => {
      for (const sheet of Array.from(doc!.styleSheets)) {
        let rules: CSSRuleList;
        try { rules = sheet.cssRules; } catch { warn('fonts from a cross-origin stylesheet are drawn with a fallback font'); continue; }
        for (const rule of Array.from(rules)) {
          if (rule.constructor.name !== 'CSSFontFaceRule' && !rule.cssText.startsWith('@font-face')) continue;
          fontCss += await inliner.inlineUrls(rule.cssText, sheet.href || doc!.baseURI) + '\n';
        }
      }
    })();
    pseudoCss = await inliner.inlineUrls(pseudoCss, doc.baseURI);
    await Promise.all([...imgWork, ...styleWork, fontWork]);

    for (const [from, to] of replacements) {
      const style = from.getAttribute('style');
      if (style && !to.getAttribute('style')) to.setAttribute('style', style);
      from.replaceWith(to);
    }
    for (const d of drops) d.remove();

    // The drawing is the whole document; the canvas keeps the asked-for area
    clone.style.setProperty('width', `${docW}px`);
    clone.style.setProperty('height', `${docH}px`);
    clone.style.setProperty('overflow', 'hidden');
    const sheetEl = doc.createElement('style');
    sheetEl.textContent = fontCss + pseudoCss;
    clone.insertBefore(sheetEl, clone.firstChild);

    const xhtml = new XMLSerializer().serializeToString(clone);
    // Rasterize only the requested region; a small viewport on a long document
    // must not allocate an image the size of the entire document.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="${x} ${y} ${w} ${h}">` +
      `<foreignObject x="0" y="0" width="${docW}" height="${docH}">${xhtml}</foreignObject></svg>`;

    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    try {
      await image.decode();
    } catch {
      throw new ShotError('the browser could not draw the page (its SVG rendering of the page failed to decode)');
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW; canvas.height = outH;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';   // what a browser shows behind a page without a background
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(image, 0, 0, outW, outH);

    // Never a blank success
    let pixels: Uint8ClampedArray;
    try {
      pixels = ctx.getImageData(0, 0, outW, outH).data;
    } catch {
      throw new ShotError('the browser marked the drawing as tainted (a cross-origin resource got into it), so it cannot be read');
    }
    let uniform = true;
    for (let i = 4; i < pixels.length; i += 4) {
      if (pixels[i] !== pixels[0] || pixels[i + 1] !== pixels[1] || pixels[i + 2] !== pixels[2] || pixels[i + 3] !== pixels[3]) { uniform = false; break; }
    }
    if (uniform && !opts.allowBlank) {
      const scope = (opts.target as HTMLElement | null) ?? doc.body;
      const hasContent = !!scope && (((scope as HTMLElement).innerText || '').trim().length > 0
        || !!scope.querySelector('img,canvas,svg,video,input,button,textarea,select'));
      throw new ShotError(hasContent
        ? 'the image is a single colour although the page has content (it may be the same colour as its background, or drawing it failed); nothing was saved, --allow-blank saves it anyway'
        : 'nothing visible to capture: the page (or element) is a single colour; nothing was saved, --allow-blank saves it anyway');
    }

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new ShotError('the browser could not encode the PNG');
    return { png: new Uint8Array(await blob.arrayBuffer()), width: outW, height: outH, warnings: [...warnings] };
  } finally {
    sandboxFrame.remove();
  }
}
