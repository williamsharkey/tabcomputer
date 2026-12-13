/**
 * page snap and page's locators (src/commands/page.ts, #184).
 *
 * `page snap` prints the preview as a compact accessibility-style tree, one line per
 * element that matters (interactive ones, headings, landmarks, lists, images, text),
 * each with a ref an agent can act on:
 *
 *   [e1] heading "Todos" level=1
 *   [e2] textbox "New todo" value=""
 *   [e3] button "Add"
 *
 * Every page action takes a target: a ref from the last snap (e3), text=Add (visible
 * text, case-insensitive, the smallest element that has it), role=button[name="Add"]
 * (role and accessible name), or a CSS selector. Actions wait (bounded) for the target
 * to be attached, visible and, for click and input, enabled, as Playwright's locators do.
 */

/** Refs from the last snap of each document (a new document, after a reload, has none) */
const refsByDoc = new WeakMap<Document, Map<string, Element>>();

const INPUT_ROLES: Record<string, string> = {
  button: 'button', submit: 'button', reset: 'button', image: 'button',
  checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton',
  search: 'searchbox', email: 'textbox', tel: 'textbox', text: 'textbox', url: 'textbox', password: 'textbox',
};

/** An element's ARIA role: its role attribute, else the implicit one of its tag (null: none worth showing) */
export function roleOf(el: Element): string | null {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit && explicit !== 'presentation' && explicit !== 'none') return explicit;
  const tag = el.tagName.toLowerCase();
  switch (tag) {
    case 'a': case 'area': return el.hasAttribute('href') ? 'link' : null;
    case 'button': return 'button';
    case 'input': {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (t === 'hidden') return null;
      return INPUT_ROLES[t] ?? 'textbox';
    }
    case 'textarea': return 'textbox';
    case 'select': return (el as HTMLSelectElement).multiple || (el as HTMLSelectElement).size > 1 ? 'listbox' : 'combobox';
    case 'option': return 'option';
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return 'heading';
    case 'img': return el.getAttribute('alt') === '' ? null : 'img';
    case 'ul': case 'ol': case 'menu': return 'list';
    case 'li': return 'listitem';
    case 'nav': return 'navigation';
    case 'main': return 'main';
    case 'header': return el.closest('article,aside,main,nav,section') ? null : 'banner';
    case 'footer': return el.closest('article,aside,main,nav,section') ? null : 'contentinfo';
    case 'aside': return 'complementary';
    case 'form': return 'form';
    case 'dialog': return 'dialog';
    case 'table': return 'table';
    case 'tr': return 'row';
    case 'th': return 'columnheader';
    case 'td': return 'cell';
    case 'progress': return 'progressbar';
    case 'meter': return 'meter';
    case 'details': return 'group';
    case 'summary': return 'button';
    case 'label': return null;
    case 'section': return el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') ? 'region' : null;
    default: return null;
  }
}

const NAME_FROM_CONTENT = new Set(['clickable', 'button', 'link', 'heading', 'listitem', 'option', 'cell', 'columnheader', 'row', 'tab', 'menuitem', 'switch', 'checkbox', 'radio', 'treeitem', 'tooltip', 'summary']);

function clean(s: string, max = 80): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/** The accessible name, roughly as the accessibility tree computes it */
export function nameOf(el: Element, role: string | null = roleOf(el)): string {
  const doc = el.ownerDocument;
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const t = by.split(/\s+/).map(id => doc.getElementById(id)?.textContent || '').join(' ');
    if (t.trim()) return clean(t);
  }
  const aria = el.getAttribute('aria-label');
  if (aria?.trim()) return clean(aria);
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (['button', 'submit', 'reset'].includes(type)) return clean((el as HTMLInputElement).value || type);
    const id = el.getAttribute('id');
    const lab = (id && doc.querySelector(`label[for="${CSS.escape(id)}"]`)) || el.closest('label');
    if (lab) {
      const copy = lab.cloneNode(true) as Element;
      copy.querySelectorAll('input,textarea,select').forEach(n => n.remove());
      if (copy.textContent?.trim()) return clean(copy.textContent);
    }
    const ph = el.getAttribute('placeholder');
    if (ph) return clean(ph);
  }
  if (tag === 'img' || tag === 'area') return clean(el.getAttribute('alt') || el.getAttribute('title') || '');
  if (role && NAME_FROM_CONTENT.has(role)) {
    const t = (el as HTMLElement).innerText ?? el.textContent ?? '';
    if (t.trim()) return clean(t);
  }
  return clean(el.getAttribute('title') || '');
}

/**
 * Whether `doc` is laid out at all. A DOM without layout (linkedom in the unit suites, a
 * window with no size) gives every element empty boxes; visibility can't be judged there,
 * so everything attached counts as visible.
 */
function hasLayout(doc: Document): boolean {
  try {
    const r = doc.documentElement?.getBoundingClientRect?.();
    return !!r && (r.width > 0 || r.height > 0) && typeof doc.defaultView?.getComputedStyle === 'function';
  } catch {
    return false;
  }
}

/** Shown on screen: in the layout and not hidden */
export function isVisible(el: Element): boolean {
  if (!el.isConnected) return false;
  if (!hasLayout(el.ownerDocument)) return true;
  const win = el.ownerDocument.defaultView;
  if (!win) return false;
  if (typeof (el as any).checkVisibility === 'function') {
    if (!(el as any).checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })) return false;
  } else {
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  }
  return el.getClientRects().length > 0;
}

function isEnabled(el: Element): boolean {
  return !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true' && !el.closest('fieldset[disabled]');
}

/** Clickable without a role: onclick, a tabindex, or a pointer cursor its parent doesn't have */
function isClickable(el: Element): boolean {
  if (el.hasAttribute('onclick')) return true;
  const ti = el.getAttribute('tabindex');
  if (ti !== null && Number(ti) >= 0) return true;
  const win = el.ownerDocument.defaultView!;
  if (!hasLayout(el.ownerDocument)) return false;
  if (win.getComputedStyle(el).cursor === 'pointer') {
    const p = el.parentElement;
    return !p || win.getComputedStyle(p).cursor !== 'pointer';
  }
  return false;
}

function states(el: Element, role: string): string {
  const out: string[] = [];
  if (role === 'heading') out.push(`level=${/^h([1-6])$/i.exec(el.tagName)?.[1] ?? el.getAttribute('aria-level') ?? '2'}`);
  if (role === 'textbox' || role === 'searchbox' || role === 'spinbutton' || role === 'combobox' || role === 'slider') {
    const v = (el as HTMLInputElement).value ?? '';
    if ((el as HTMLInputElement).type === 'password') out.push(`value=${JSON.stringify('•'.repeat(v.length))}`);
    else out.push(`value=${JSON.stringify(clean(String(v), 60))}`);
  }
  if ((role === 'checkbox' || role === 'radio' || role === 'switch') && ((el as HTMLInputElement).checked || el.getAttribute('aria-checked') === 'true')) out.push('checked');
  if (role === 'option' && ((el as HTMLOptionElement).selected || el.getAttribute('aria-selected') === 'true')) out.push('selected');
  const exp = el.getAttribute('aria-expanded');
  if (exp) out.push(`expanded=${exp}`);
  if (!isEnabled(el)) out.push('disabled');
  if (role === 'link') { const h = el.getAttribute('href'); if (h) out.push(`href=${JSON.stringify(clean(h, 60))}`); }
  if (role === 'list') out.push(`(${el.querySelectorAll(':scope > li, :scope > [role=listitem]').length})`);
  return out.length ? ' ' + out.join(' ') : '';
}

export interface SnapResult { text: string; count: number; truncated: number }

/** The snapshot of `root` (default: the body), with fresh refs for its document */
export function snapshot(doc: Document, root: Element | null = doc.body, max = 300): SnapResult {
  const refs = new Map<string, Element>();
  refsByDoc.set(doc, refs);
  const lines: string[] = [];
  let truncated = 0;
  let n = 0;
  if (!root) return { text: '', count: 0, truncated: 0 };

  const emit = (line: string) => { if (lines.length < max) lines.push(line); else truncated++; };

  const walk = (el: Element, depth: number) => {
    if (!isVisible(el) && el.tagName !== 'BODY') return;
    if (el.getAttribute('aria-hidden') === 'true') return;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') return;
    let role = el === doc.body ? null : roleOf(el);
    if (!role && el !== root && isClickable(el)) role = 'clickable';
    let childDepth = depth;
    if (role) {
      const ref = `e${++n}`;
      refs.set(ref, el);
      const name = nameOf(el, role);
      emit(`${'  '.repeat(depth)}[${ref}] ${role}${name ? ` ${JSON.stringify(name)}` : ''}${states(el, role)}`);
      childDepth = depth + 1;
      // Its name already says what its text is
      if (NAME_FROM_CONTENT.has(role) || role === 'textbox' || role === 'img') {
        const controls = (parent: Element) => {
          for (const c of Array.from(parent.children)) {
            if (!isVisible(c) || c.getAttribute('aria-hidden') === 'true') continue;
            if (roleOf(c) || isClickable(c)) walk(c, childDepth);
            else controls(c);
          }
        };
        controls(el);
        return;
      }
    }
    // Text directly in this element (runs between child elements); a label's text is
    // already the name of the control it labels
    const labelsControl = tag === 'LABEL' && !!(el as HTMLLabelElement).control;
    let text = '';
    const flush = () => { const t = clean(text, 120); if (t && !labelsControl) emit(`${'  '.repeat(childDepth)}text ${JSON.stringify(t)}`); text = ''; };
    for (const c of Array.from(el.childNodes)) {
      if (c.nodeType === 3) text += c.textContent;
      else if (c.nodeType === 1) {
        const ce = c as Element;
        // inline formatting without a role stays part of the text run
        if (!roleOf(ce) && !isClickable(ce) && /^(B|I|EM|STRONG|SPAN|SMALL|CODE|KBD|MARK|SUB|SUP|U|S|ABBR|TIME|BR)$/.test(ce.tagName) && !ce.querySelector('a,button,input,select,textarea,[role],[onclick],[tabindex]')) {
          if (isVisible(ce) && ce.getAttribute('aria-hidden') !== 'true') text += ce.tagName === 'BR' ? ' ' : ((ce as HTMLElement).innerText ?? ce.textContent ?? '');
          continue;
        }
        flush();
        walk(ce, childDepth);
      }
    }
    flush();
  };
  walk(root, 0);
  if (truncated) lines.push(`… ${truncated} more lines (page snap SELECTOR narrows it, --max N shows more)`);
  return { text: lines.join('\n'), count: n, truncated };
}

/** Matches for a target, in document order */
function find(doc: Document, target: string): { els: Element[]; error?: string } {
  if (/^e\d+$/.test(target)) {
    const el = refsByDoc.get(doc)?.get(target);
    if (!el) return { els: [], error: `${target} isn't a ref of this page: run page snap (refs last until the page reloads)` };
    return { els: el.isConnected ? [el] : [] };
  }
  if (target.startsWith('text=')) {
    let want = target.slice(5).trim();
    let exact = false;
    if (/^".*"$/.test(want)) { want = want.slice(1, -1); exact = true; }
    const w = want.toLowerCase();
    const hits: Element[] = [];
    const all = doc.body ? [doc.body, ...Array.from(doc.body.querySelectorAll('*'))] : [];
    for (const el of all) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
      const t = clean((el as HTMLElement).innerText ?? el.textContent ?? '', 10_000).toLowerCase();
      const ok = exact ? t === w : t.includes(w);
      if (ok) hits.push(el);
    }
    // the smallest elements that have the text: drop any that contain another hit
    return { els: hits.filter(h => !hits.some(o => o !== h && h.contains(o))) };
  }
  const rm = /^role=([\w-]+)(?:\[name=(?:"([^"]*)"|'([^']*)'|([^\]]*))\])?$/.exec(target);
  if (rm) {
    const role = rm[1];
    const name = rm[2] ?? rm[3] ?? rm[4];
    const all = doc.body ? Array.from(doc.body.querySelectorAll('*')) : [];
    // `clickable` is snap's name for an element with a click handler and no role
    const byRole = all.filter(el => (roleOf(el) ?? (role === 'clickable' && isClickable(el) ? 'clickable' : null)) === role);
    if (name === undefined) return { els: byRole };
    const exactHits = byRole.filter(el => nameOf(el, role) === name);
    if (exactHits.length) return { els: exactHits };
    const n2 = name.toLowerCase();
    return { els: byRole.filter(el => nameOf(el, role).toLowerCase().includes(n2)) };
  }
  if (target.startsWith('role=')) return { els: [], error: `not a role locator: ${target} (role=button or role=button[name="Save"])` };
  try {
    return { els: Array.from(doc.querySelectorAll(target)) };
  } catch {
    return { els: [], error: `not a ref, text=, role= or CSS selector: ${target}` };
  }
}

export interface Located { el: Element; doc: Document }

/**
 * Wait (up to timeoutMs) for `target` in the iframe's current document to be attached, visible
 * and, with `enabled`, enabled; throws an Error saying what was last seen. The first visible
 * match is taken (several matches are fine, as for querySelector).
 */
export async function locate(iframe: HTMLIFrameElement, target: string, opts: { visible?: boolean; enabled?: boolean; timeoutMs?: number } = {}): Promise<Located> {
  const timeout = opts.timeoutMs ?? 2000;
  const visible = opts.visible ?? true;
  const start = Date.now();
  let last = 'matched nothing';
  for (;;) {
    const doc = iframe.contentDocument;
    if (doc) {
      const { els, error } = find(doc, target);
      if (error) throw new Error(error);
      if (!els.length) last = 'matched nothing';
      else {
        const shown = visible ? els.filter(isVisible) : els;
        if (!shown.length) last = `matched ${els.length} element${els.length > 1 ? 's' : ''}, none visible`;
        else {
          const usable = opts.enabled ? shown.filter(isEnabled) : shown;
          if (usable.length) return { el: usable[0], doc };
          last = `matched ${shown.length} visible element${shown.length > 1 ? 's' : ''}, all disabled`;
        }
      }
    }
    if (Date.now() - start >= timeout) {
      throw new Error(last === 'matched nothing' ? `element not found: ${target} (after ${timeout} ms)` : `element not ready: ${target} (${last} after ${timeout} ms)`);
    }
    await new Promise(r => setTimeout(r, 50));
  }
}
