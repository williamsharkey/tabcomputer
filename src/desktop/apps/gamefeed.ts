/**
 * Game Feed (docs/GAMEFEED.md, gamefeed.tabcomputer.com): tap instead of prompting.
 * A grid of live games and prompt cards, sized for the screen (6 on a phone, up to 12-16
 * on a desktop). Each cell has ♥ and 👎; tapping a cell picks it to be mixed into the next
 * generation; games can be 📌 pinned and ▶ played (and changed: "make it easier"). New
 * keeps at most half the grid (pins, the latest hearts and typed prompts) and makes the rest:
 * games start as a copy of a template (a picked game, a liked one, a preset) so the cell is never
 * black, and Claude (in this tab, Haiku, one-shot) rebuilds each toward its idea while you watch.
 * Hearts and thumbs-down steer the ideas Claude proposes next. ◀ ▶ go through generations.
 */
import type { AppContext } from '../index';
import type { DesktopWindow } from '../wm';
import { ShiroTerminal } from '../../terminal';
import { terminalTheme } from '../terminal-app';
import * as S from '../../gamestudio/studio';
import * as F from '../../gamefeed/feed';
import { MODS } from '../../gamefeed/ideas';
import { Builder, jobCommand, parseIdeas, type Job } from '../../gamefeed/builder';
import { CLAUDE_SIGNIN, CLAUDE_ONWARD, CLAUDE_READY } from '../../gamestudio/claude-screen';

const HOME = '/home/user/feed';
const STATE = `${HOME}/feed.json`;
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CSS = `
.sd-win.gf-full{position:fixed!important;inset:0!important;width:auto!important;height:auto!important;z-index:100001!important;border-radius:0!important;box-shadow:none!important}
.sd-win.gf-full>.sd-titlebar,.sd-win.gf-full>.sd-resize{display:none!important}.sd-win.gf-full .sd-body{border-radius:0!important}
.sd-win.gf-full.sd-opening{opacity:1!important;transform:none!important}.sd-win.gf-full{transition:none!important}
.sd-phone .sd-win.gf-full{top:0!important;bottom:0!important}
.sd-phone:has(.sd-win.gf-full:not(.sd-minimized)) .sd-pill{display:none}
.gf-top{padding-top:max(6px,env(safe-area-inset-top))}
.gf-bar button.gf-dot{min-width:0;min-height:36px;width:22px;padding:0;border:0;background:none;display:inline-flex;align-items:center;justify-content:center}
.gf-dot i{display:block;width:14px;height:14px;border-radius:50%;background:#febc2e;box-shadow:inset 0 0 0 .5px rgba(0,0,0,.25)}
.gf-dot:hover i{background:#ffcc4d}
.gf{display:flex;flex-direction:column;height:100%;background:#0c0d13;color:#eef;font:14px/1.3 system-ui,-apple-system,sans-serif;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.gf-bar{display:flex;gap:6px;align-items:center;padding:6px 8px}
.gf-bar button,.gf-playbar button,.gf-acts button,.gf-chips button{min-width:38px;min-height:36px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#eef;font:600 15px system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
.gf-bar button:disabled{opacity:.35}
.gf-new{white-space:nowrap;background:linear-gradient(135deg,#ff5f8f,#ffb347)!important;color:#1a0f12!important;border:0!important;padding:0 14px}
.gf-status{font-size:12px;opacity:.8;padding:3px 9px;border-radius:10px;background:rgba(126,240,193,.14);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}
.gf-grid{position:relative;flex:1;min-height:0;overflow:hidden}
.gf-canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.gf-cells{position:absolute;inset:0}
.gf-cell{position:absolute;box-sizing:border-box;border:3px solid transparent;border-radius:14px;overflow:hidden;cursor:pointer;touch-action:manipulation}
.gf-cell.sel{border-color:#7ef0c1;box-shadow:inset 0 0 0 2px #0c0d13}
.gf-cell.down{opacity:.32;filter:grayscale(1)}
.gf-art{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:14px 12px 52px;box-sizing:border-box}
.gf-ptext{color:#fff;text-align:center;text-shadow:0 2px 10px rgba(0,0,0,.45);font-size:clamp(15px,4.6cqmin,30px);line-height:1.15;overflow:hidden;display:-webkit-box;-webkit-line-clamp:6;-webkit-box-orient:vertical}
.gf-cell{container-type:size}
.gf-label{position:absolute;left:6px;top:6px;right:6px;font:700 13px system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;pointer-events:none}
.gf-label small{display:block;font-weight:500;opacity:.85;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gf-chip{display:inline-block;margin-top:4px;padding:1px 7px;border-radius:8px;font:600 11px system-ui;background:rgba(0,0,0,.55)}
.gf-chip.building{background:rgba(90,150,255,.75);animation:gfpulse 1.2s ease-in-out infinite}
@keyframes gfpulse{50%{opacity:.55}}
.gf-acts{position:absolute;left:6px;right:6px;bottom:6px;display:flex;gap:5px;justify-content:flex-start}
.gf-acts button{background:rgba(12,13,19,.62);min-width:36px;min-height:34px;font-size:16px;padding:0 6px}
.gf-acts button.on{background:#ff4f7b;border-color:#ff4f7b}
.gf-acts button.dn.on{background:#555;border-color:#888}
.gf-acts .sp{flex:1}
.gf-check{position:absolute;right:6px;top:6px;padding:2px 8px;border-radius:9px;background:#7ef0c1;color:#0c0d13;font:800 11px system-ui;display:none}
.gf-cell.sel .gf-check{display:block}
.gf-play{position:absolute;inset:0;display:none;pointer-events:none}
.gf-play .gf-playbar{pointer-events:auto;position:absolute;left:0;right:0;top:0;display:flex;gap:6px;align-items:center;padding:6px;background:linear-gradient(rgba(12,13,19,.85),rgba(12,13,19,0))}
.gf-chips{display:none;gap:6px;overflow-x:auto;padding:6px 8px 0;-webkit-overflow-scrolling:touch;scrollbar-width:none}
.gf-playing .gf-chips{display:flex}
@media (max-width:420px){.gf-name{display:none}}
.gf-chips button{flex:0 0 auto;white-space:nowrap;font-size:13px;padding:0 10px;background:rgba(12,13,19,.7)}
.gf-input{flex:1;min-width:0;padding:9px 11px;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.06);color:#eef;font:16px system-ui,sans-serif}
.gf-signin{position:absolute;inset:6%;display:none;flex-direction:column;background:#14151d;border:1px solid #333;border-radius:14px;overflow:hidden;z-index:3}
.gf-signin .gf-term{position:relative;flex:1;min-height:0}
.gf-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:.6}
`;

export function open(ctx: AppContext, args: Record<string, unknown> = {}): DesktopWindow {
  const { wm, fs } = ctx;
  const wa = wm.workArea();
  const root = document.createElement('div');
  root.className = 'sd-app gf';
  root.tabIndex = 0;
  root.innerHTML = `
    <div class="gf-bar gf-top">
      <button class="gf-dot" data-act="min" title="Show the desktop (this computer's other apps)" aria-label="Minimize"><i></i></button>
      <button data-act="back" title="Back a generation" aria-label="Back">◀</button>
      <button data-act="fwd" title="Forward a generation" aria-label="Forward">▶</button>
      <b class="gf-name" style="margin:0 4px;white-space:nowrap">Game Feed</b>
      <span class="gf-status" data-act="status"></span>
      <span style="flex:1"></span>
      <button class="gf-new" data-act="new" title="Keep hearts, pins and your prompts; make new ones from what you picked">⟳ New</button>
    </div>
    <div class="gf-grid">
      <canvas class="gf-canvas"></canvas>
      <div class="gf-cells"></div>
      <div class="gf-play">
        <div class="gf-playbar"><button data-act="close" aria-label="Back to the feed">✕</button><b class="gf-ptitle" style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></b><button data-act="pheart" aria-label="Heart">♥</button></div>
        <div class="gf-controls" style="position:absolute;inset:0;pointer-events:none"></div>
      </div>
      <div class="gf-signin">
        <div class="gf-bar"><b style="flex:1">Connect Claude to build games</b><button data-act="signin-close">✕</button></div>
        <div style="padding:0 10px 6px;font-size:13px;opacity:.85">Sign in once in this tab; Claude (Haiku) then builds every new cell while you watch. Your games stay in this browser.</div>
        <div class="gf-term"></div>
      </div>
    </div>
    <div class="gf-chips"></div>
    <div class="gf-bar gf-bottom" style="padding-bottom:max(6px,env(safe-area-inset-bottom))">
      <input class="gf-input" placeholder="Add a prompt…" enterkeyhint="done" autocomplete="off">
      <button data-act="add">Add</button>
    </div>`;
  const win = wm.createWindow({ appId: 'gamefeed', title: 'Game Feed', width: Math.min(1100, wa.width - 40), height: Math.min(760, wa.height - 40), content: { kind: 'dom', element: root } });
  if (!document.getElementById('gf-css')) { const st = document.createElement('style'); st.id = 'gf-css'; st.textContent = CSS; document.head.appendChild(st); }
  if (args.full === true) win.element.classList.add('gf-full');
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const canvas = $<HTMLCanvasElement>('.gf-canvas');
  const cellsEl = $('.gf-cells');
  const input = $<HTMLInputElement>('.gf-input');
  const statusEl = $('.gf-status');
  const playEl = $('.gf-play');
  const phone = () => Math.min(innerWidth, innerHeight) < 600;
  const stage = new S.Stage(canvas, { idleHz: phone() ? 20 : 30 });
  stage.active = -1;
  stage.start();
  let state: F.FeedState = F.emptyState();
  let presets: S.PresetInfo[] = [];
  /** the games on screen: cell id → its live session */
  const live = new Map<string, S.Session>();
  let shown: F.Cell[] = [];
  let playing: { cell: F.Cell; session: S.Session } | null = null;
  let audio: AudioContext | null = null;
  let loadRun = 0;

  // ── state on disk (this browser) ──
  let saveTimer = 0;
  const save = () => { clearTimeout(saveTimer); saveTimer = window.setTimeout(() => { void fs.mkdir(HOME, { recursive: true }).then(() => fs.writeFile(STATE, JSON.stringify(state))).catch(() => {}); }, 300); };
  async function load() {
    try { const t = await fs.readFile(STATE, 'utf8'); const s = JSON.parse(String(t)); if (s?.v === 1) state = s; } catch { /* first visit */ }
  }

  // ── Claude: hidden terminals run the jobs; one shows for the sign-in ──
  const workers = ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) >= 8 && !phone() ? 2 : 1;
  const shells: Array<{ shell: any; term: ShiroTerminal }> = [];
  const hidden = document.createElement('div');
  hidden.style.cssText = 'position:absolute;left:-10000px;top:0;width:640px;height:320px;overflow:hidden';
  root.appendChild(hidden);
  const workerShell = (w: number) => {
    if (!shells[w]) {
      const pane = document.createElement('div'); pane.style.cssText = 'position:absolute;inset:0'; hidden.appendChild(pane);
      const shell = ctx.makeShell!();
      const term = new ShiroTerminal(pane, shell);
      shell.setTerminal(term);
      shells[w] = { shell, term };
    }
    return shells[w].shell;
  };
  /** each folder's skills, installed before its job runs */
  const prepared = new Map<string, Promise<void>>();
  const builder = new Builder(async (w, cwd, line) => { await prepared.get(cwd)?.catch(() => {}); return workerShell(w).exec(line); }, {
    workers,
    command: (j) => jobCommand(j, { model: S.TEXTS.MODEL, system: S.TEXTS.systemPrompt('master'), disallowed: S.TEXTS.UNUSED_TOOLS }),
    onStart: (j) => { const c = state.cells[j.cell]; if (c) { c.status = 'building'; paintCell(c); } showStatus(); },
    onDone: (j, r) => { void finished(j, r); },
    onSignin: () => { showStatus(); for (const c of F.current(state)) if (c.status === 'queued') paintCell(c); },
  });
  async function finished(j: Job, r: { ok: boolean; text: string; cost: number }) {
    if (j.kind === 'propose') {
      const ideas = parseIdeas(r.text);
      if (ideas.length) { state.ideas = [...state.ideas, ...ideas].slice(-60); save(); }
      showStatus(); return;
    }
    const c = state.cells[j.cell];
    // the skills were for this job only: a feed keeps many games, and they're the same for all
    void fs.rm(`${j.dir}/.claude/skills`, { recursive: true }).catch(() => {});
    if (!c) return;
    c.status = r.ok ? 'built' : 'failed';
    try { c.title = JSON.parse(String(await fs.readFile(`${j.dir}/game.json`, 'utf8'))).title ?? c.title; } catch { /* kept */ }
    save(); paintCell(c); showStatus();
    // a game the agent left broken goes back to what it was (the live session keeps the last version that ran)
  }
  function queueBuild(c: F.Cell, kind: 'build' | 'mod', text = c.text, front = false) {
    if (!c.dir) return;
    c.status = 'queued';
    const template = (c.from ?? []).map((f) => (f.startsWith('preset:') ? presets.find((p) => p.id === f.slice(7))?.title ?? f.slice(7) : state.cells[f]?.title ?? '')).filter(Boolean).join(' + ');
    prepared.set(c.dir, S.installSkills(fs, c.dir));
    builder.add({ cell: c.id, dir: c.dir, kind, text, template, taste: F.tasteSummary(state) }, front);
  }
  function queuePropose() {
    builder.add({ cell: '_propose', dir: HOME, kind: 'propose', text: '', taste: F.tasteSummary(state), avoid: state.seen }, true);
  }

  // sign-in: Claude in a terminal over the grid, until it is at its input
  let signin: { term: ShiroTerminal; timer: number; done: Set<string> } | null = null;
  function openSignin() {
    const box = $('.gf-signin'); box.style.display = 'flex';
    if (signin) return;
    const shell = ctx.makeShell!(); shell.cwd = HOME;
    const term = new ShiroTerminal($('.gf-signin .gf-term'), shell);
    shell.setTerminal(term);
    try { term.term.options.theme = { ...terminalTheme('dark'), background: '#14151d' }; } catch { /* older xterm */ }
    term.startPane();
    void fs.mkdir(HOME, { recursive: true }).then(() => term.injectInput(`claude --model ${S.TEXTS.MODEL}\r`));
    const done = new Set<string>();
    const timer = window.setInterval(() => {
      const x = term.term as any; const b = x.buffer.active; let text = '';
      for (let i = 0; i < x.rows; i++) text += (b.getLine(b.viewportY + i)?.translateToString(true) ?? '') + '\n';
      const onward = CLAUDE_ONWARD.find(([k, re]) => re.test(text) && !done.has(k));
      if (onward) { done.add(onward[0]); term.injectInput('\r'); return; }
      if (!CLAUDE_SIGNIN.test(text) && CLAUDE_READY.test(text)) {
        // signed in: back to the feed, and the jobs go on
        term.injectInput('/exit\r');
        clearInterval(timer);
        window.setTimeout(() => { try { term.dispose(); } catch { /* gone */ } $('.gf-signin .gf-term').innerHTML = ''; signin = null; }, 1500);
        box.style.display = 'none';
        builder.resume(); showStatus();
      }
    }, 500);
    signin = { term, timer, done };
  }

  function showStatus() {
    const building = builder.running.size, queued = builder.queue.filter((j) => j.kind !== 'propose').length;
    const txt = builder.waiting ? 'Connect Claude to build ›' : builder.installing ? 'Getting Claude ready in this tab…'
      : building || queued ? `Claude is building${queued ? ` · ${queued} waiting` : ''}${builder.spent ? ` · ${(builder.spent * 100).toFixed(1)}¢` : ''}`
      : state.gens.length ? `${F.current(state).filter((c) => c.heart).length} ♥ · ${(F.current(state).filter((c) => c.selected)).length} picked` : '';
    statusEl.textContent = txt;
    statusEl.style.background = builder.waiting ? 'rgba(255,190,90,.3)' : building ? 'rgba(90,150,255,.3)' : 'rgba(126,240,193,.14)';
    ($('[data-act=back]') as HTMLButtonElement).disabled = !F.canBack(state);
    ($('[data-act=fwd]') as HTMLButtonElement).disabled = !F.canForward(state);
  }

  // ── the grid: games on the shared WebGL stage, cards and buttons as DOM over it ──
  async function render() {
    const run = ++loadRun;
    const cells = F.current(state);
    shown = cells;
    for (const [id, s] of live) if (!cells.some((c) => c.id === id)) { S.closeSession(s); s.game.audio.muted = true; live.delete(id); }
    stage.clear();
    // the feed's grid for this screen (whole rows); a count that doesn't fill it (a generation made on another screen) gets the squarest
    const g = F.feedGrid(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight);
    stage.cols = g.n === cells.length ? g.cols : null;
    stage.reserve(cells.length);
    cellsEl.innerHTML = '';
    for (const c of cells) cellsEl.appendChild(cellEl(c));
    placeCells();
    showStatus();
    // games load one per frame, so the grid fills in without a long stall
    for (const [slot, c] of cells.entries()) {
      if (c.kind !== 'game' || !c.dir) continue;
      await new Promise((r) => requestAnimationFrame(r));
      if (run !== loadRun) return;
      const had = live.get(c.id);
      if (had) { stage.add(had.game, { slot }); continue; }
      try {
        const s = await S.openSession(fs, c.dir, stage, { slot, seed: slot + 1, audioCtx: null });
        if (run !== loadRun) { S.closeSession(s); return; }
        s.game.audio.muted = true;
        const bot = S.TG.defaultBot(s.game);
        let endedAt = -1;
        s.game.opts.beforeStep = (g: any) => {
          if (playing?.session === s) return;
          if (g.over) { if (endedAt < 0) endedAt = g.t; else if (g.t - endedAt > 2.5) { endedAt = -1; g.restart(); } return; }
          bot(g);
        };
        live.set(c.id, s);
        if (!c.title) { c.title = s.game.manifest.title; paintCell(c); }
      } catch (e) { console.warn('[gamefeed] game', c.id, e); c.status = 'failed'; paintCell(c); }
    }
  }
  function placeCells() {
    const rects = stage.rects;
    [...cellsEl.children].forEach((el, i) => {
      const r = rects[i]; if (!r) return;
      const gap = 3;
      Object.assign((el as HTMLElement).style, { left: `${r.x + gap}px`, top: `${r.y + gap}px`, width: `${r.w - 2 * gap}px`, height: `${r.h - 2 * gap}px` });
    });
  }
  function cellEl(c: F.Cell): HTMLElement {
    const el = document.createElement('div');
    el.className = 'gf-cell';
    el.dataset.id = c.id;
    el.dataset.kind = c.kind;
    paint(el, c);
    return el;
  }
  function paint(el: HTMLElement, c: F.Cell) {
    el.classList.toggle('sel', !!c.selected);
    el.classList.toggle('down', !!c.down);
    const acts = `<div class="gf-acts"><button data-do="heart" class="${c.heart ? 'on' : ''}" aria-label="Heart">♥</button><button data-do="down" class="dn ${c.down ? 'on' : ''}" aria-label="Thumbs down">👎</button><span class="sp"></span>${c.kind === 'game' ? `<button data-do="pin" class="${c.pinned ? 'on' : ''}" aria-label="Pin">📌</button><button data-do="play" aria-label="Play">▶</button>` : ''}</div><div class="gf-check">✓ mix</div>`;
    if (c.kind === 'prompt') {
      const a = F.artFor(c.text);
      el.innerHTML = `<div class="gf-art" style="background:${a.background}"><div class="gf-ptext" style="font-family:${esc(a.font.family)};font-style:${a.font.style};font-weight:${a.font.weight};text-transform:${a.font.transform};transform:rotate(${a.tilt}deg)">${esc(c.text)}</div></div>${c.typed ? '<div class="gf-label"><span class="gf-chip">yours</span></div>' : ''}${acts}`;
    } else {
      const st = c.status === 'building' ? '<span class="gf-chip building">Claude is building…</span>' : c.status === 'queued' ? `<span class="gf-chip">${builder.waiting || builder.installing ? 'waits for Claude' : 'up next'}</span>` : c.status === 'failed' ? '<span class="gf-chip">kept as it was</span>' : '';
      el.innerHTML = `<div class="gf-label">${esc(c.title ?? '…')}<small>${esc(c.text)}</small>${st}</div>${acts}`;
    }
  }
  function paintCell(c: F.Cell) { const el = cellsEl.querySelector<HTMLElement>(`[data-id="${c.id}"]`); if (el) paint(el, c); }

  // taps: a button does its thing; the cell itself toggles "pick to mix"
  cellsEl.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.gf-cell'); if (!el) return;
    const c = state.cells[el.dataset.id!]; if (!c) return;
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')?.dataset.do;
    const now = Date.now();
    if (act === 'heart') { c.heart = c.heart ? 0 : now; if (c.heart) c.down = 0; }
    else if (act === 'down') { c.down = c.down ? 0 : now; if (c.down) { c.heart = 0; c.selected = false; c.pinned = 0; } }
    else if (act === 'pin') {
      if (c.pinned) c.pinned = 0;
      else {
        const pins = F.current(state).filter((x) => x.pinned).sort((a, b) => a.pinned! - b.pinned!);
        const max = F.limits(shown.length || F.feedSize(canvas.clientWidth, canvas.clientHeight)).pins;
        if (pins.length >= max) pins[0].pinned = 0; // the oldest pin makes room
        c.pinned = now; c.down = 0;
      }
    } else if (act === 'play') { void play(c); return; }
    else if (!c.down) c.selected = !c.selected;
    paint(el, c); save(); showStatus();
    // repaint pins that lost theirs
    if (act === 'pin') for (const x of F.current(state)) paintCell(x);
  });

  async function refresh() {
    if (playing) closePlay();
    const n = F.feedSize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight - 120);
    const p = F.plan(state, n, presets.map((x) => x.id));
    const keepIds = new Set(p.keep.map((c) => c.id));
    builder.keepOnly(keepIds);
    const made: F.Cell[] = [];
    const games: Array<[F.Cell, boolean]> = [];
    for (const m of p.make) {
      if (m.kind === 'prompt') { made.push({ id: F.newId(state, 'prompt'), kind: 'prompt', text: m.text, born: state.gens.length, source: state.ideas.includes(m.text) ? 'claude' : 'ideas' }); continue; }
      const id = F.newId(state, 'game');
      const c: F.Cell = { id, kind: 'game', text: m.text, dir: `${HOME}/g/${id}`, from: m.template, status: 'queued', born: state.gens.length, title: titleOf(m.template) };
      made.push(c); games.push([c, m.mod]);
    }
    F.pushGeneration(state, p.keep, made);
    for (const dir of F.prune(state, 12)) void fs.rm(dir, { recursive: true }).catch(() => {});
    save();
    // the new games' folders: a copy of each template, a little varied, so a cell shows a game at once
    await Promise.all(games.map(async ([c, mod], k) => {
      try { await makeFolder(c, k); } catch (e) { console.warn('[gamefeed] template', c.id, e); c.status = 'failed'; }
      if (c.status !== 'failed') queueBuild(c, mod ? 'mod' : 'build');
    }));
    if (games.length) queuePropose();
    await render();
    // asking for new games is when Claude is needed: the sign-in, if it hasn't happened in this tab
    if (builder.waiting) openSignin();
  }
  const titleOf = (from: string[]) => from.map((f) => (f.startsWith('preset:') ? presets.find((p) => p.id === f.slice(7))?.title : state.cells[f]?.title) ?? '').filter(Boolean).join(' + ');
  async function makeFolder(c: F.Cell, k: number) {
    const dirs: string[] = [];
    for (const f of c.from ?? []) {
      if (f.startsWith('preset:')) { const id = f.slice(7); const tmp = `/tmp/game-presets/${id}`; if (!(await fs.exists(`${tmp}/game.json`))) await S.installPreset(fs, id, tmp); dirs.push(tmp); }
      else if (state.cells[f]?.dir && (await fs.exists(`${state.cells[f].dir}/game.json`))) dirs.push(state.cells[f].dir!);
    }
    if (!dirs.length) { const any = presets[k % Math.max(1, presets.length)]?.id ?? 'horde'; const tmp = `/tmp/game-presets/${any}`; if (!(await fs.exists(`${tmp}/game.json`))) await S.installPreset(fs, any, tmp); dirs.push(tmp); }
    if (dirs.length > 1) { await S.combineInto(fs, c.dir!, dirs); return; }
    await S.copyGame(fs, dirs[0], c.dir!);
    // a little variety (colors, numbers) so two cells from one template don't look the same before Claude gets to them
    try {
      const data = await S.loadData(fs, c.dir!);
      const v = S.TG.cheapVariant(data, (state.next * 7919 + k * 101) >>> 0);
      await S.writeFiles(fs, c.dir!, { 'game.json': JSON.stringify(v.data.manifest, null, 2), 'style.json': JSON.stringify(v.data.style, null, 2) });
    } catch { /* the plain copy is fine */ }
  }

  // ── play one game, full size; change it with a chip or the prompt box ──
  async function play(c: F.Cell) {
    const s = live.get(c.id); if (!s) return;
    playing = { cell: c, session: s };
    if (!audio) { try { audio = new AudioContext(); } catch { /* no audio */ } }
    if (audio) { s.game.audio.setContext(audio); s.game.audio.muted = false; }
    s.game.restart();
    stage.clear(); stage.cols = null; stage.add(s.game); stage.active = 0; stage.layout();
    cellsEl.style.display = 'none';
    playEl.style.display = 'block'; root.classList.add('gf-playing');
    $('.gf-ptitle').textContent = c.title ?? '';
    ($('[data-act=pheart]')).style.background = c.heart ? '#ff4f7b' : '';
    s.game.controls?.dispose();
    s.game.controls = new S.TG.Controls(s.game, { document, parent: $('.gf-controls') });
    const chips = $('.gf-chips'); chips.innerHTML = '';
    for (const m of MODS.slice(0, 6)) { const b = document.createElement('button'); b.textContent = m.replace(/^make it /, '').replace(/^add /, '+ '); b.title = m; b.onclick = () => modPlaying(m); chips.appendChild(b); }
    input.placeholder = 'Change this game (e.g. make it less difficult)…';
    root.focus();
  }
  function modPlaying(text: string) {
    if (!playing) return;
    const c = playing.cell;
    c.text = text; c.status = 'queued';
    queueBuild(c, 'mod', text, true);
    save(); showStatus();
    $('.gf-ptitle').textContent = `${c.title ?? ''} · Claude: ${text}`;
  }
  function closePlay() {
    if (!playing) return;
    const s = playing.session;
    s.game.controls?.dispose(); s.game.controls = null;
    s.game.audio.muted = true;
    playing = null;
    playEl.style.display = 'none'; cellsEl.style.display = ''; root.classList.remove('gf-playing');
    input.placeholder = 'Add a prompt…';
    stage.active = -1;
    void render();
  }
  root.addEventListener('keydown', (e) => {
    if (!playing || (e.target as HTMLElement).closest('input,textarea,.gf-signin')) return;
    const g = playing.session.game;
    if (e.key === 'Escape') { closePlay(); return; }
    if (e.code === 'KeyR' && g.over) { g.restart(); return; }
    g.input.down.add(e.code);
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  });
  root.addEventListener('keyup', (e) => { playing?.session.game.input.down.delete(e.code); });

  // ── the bars ──
  function addTyped() {
    const text = input.value.trim(); if (!text) return;
    input.value = ''; input.blur();
    if (playing) { modPlaying(text); return; }
    const c = F.typedPrompt(state, text);
    save();
    // it goes first on the grid; the last cell makes room
    const ids = state.gens[state.at];
    const n = Math.max(shown.length, 1);
    if (ids.length > n) { const drop = [...ids].reverse().find((id) => !state.cells[id]?.pinned && !state.cells[id]?.heart && !state.cells[id]?.typed); if (drop) ids.splice(ids.indexOf(drop), 1); }
    void render();
    void c;
  }
  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]'); if (!b) return;
    switch (b.dataset.act) {
      case 'new': void refresh(); break;
      case 'min': win.minimize(); break;
      case 'back': if (F.step(state, -1)) { save(); void render(); } break;
      case 'fwd': if (F.step(state, 1)) { save(); void render(); } break;
      case 'add': addTyped(); break;
      case 'close': closePlay(); break;
      case 'pheart': if (playing) { const c = playing.cell; c.heart = c.heart ? 0 : Date.now(); b.style.background = c.heart ? '#ff4f7b' : ''; save(); } break;
      case 'status': if (builder.waiting) openSignin(); break;
      case 'signin-close': $('.gf-signin').style.display = 'none'; break;
    }
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTyped(); } });

  const ro = new ResizeObserver(() => { stage.layout(); placeCells(); });
  ro.observe(canvas);
  (root as any).__feed = { get state() { return state; }, stage, builder, refresh, render, live };
  win.on('close', () => {
    stage.stop(); ro.disconnect();
    for (const s of live.values()) S.closeSession(s);
    for (const w of shells) { try { w.term.dispose(); } catch { /* gone */ } }
    if (signin) { clearInterval(signin.timer); try { signin.term.dispose(); } catch { /* gone */ } }
    stage.renderer.dispose();
  });

  void (async () => {
    statusEl.textContent = 'loading…';
    await load();
    try { presets = await S.presets(); } catch { presets = []; }
    if (!state.gens.length) await refresh();
    else {
      await render();
      // cells that were waiting when the page closed go back in the queue
      for (const c of F.current(state)) if (c.kind === 'game' && (c.status === 'queued' || c.status === 'building')) queueBuild(c, 'build');
      showStatus();
    }
  })();
  return win;
}
