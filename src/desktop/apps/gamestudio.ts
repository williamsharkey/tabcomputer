/**
 * Game Studio (docs/GAMESTUDIO.md): make three.js games with agents, live.
 *   Wall:  the presets, all running, one WebGL context. Hover plays one; click picks
 *          up to three (the first is the base); a prompt and Go makes the game.
 *   Play:  the game in this window. Saving any of its files updates it while it runs.
 *          ` opens the agents over it (one terminal per role, Claude Code on the page);
 *          the Signals drawer shows errors (compressed) and watches.
 *   Tiles: 4 to 16 variants of the game; promote, trash or pin; a direction; next batch.
 */
import type { AppContext } from '../index';
import type { DesktopWindow } from '../wm';
import { ShiroTerminal } from '../../terminal';
import { terminalTheme } from '../terminal-app';
import * as S from '../../gamestudio/studio';

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'game';
const ROLE_FILES: Record<string, string> = {
  master: 'the whole game', gameplay: 'systems/move, systems/gameplay, tunables', art: 'prefabs.js, style.json', sound: 'sfx.js', music: 'music.js',
  level: 'setup.js', ui: 'systems/ui', errors: 'fixes and signals.json filters', watcher: 'signals.json watches',
};
/** Live Claude terminals at once: each is a few hundred MB */
const maxAgents = () => (((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 8 ? 2 : 4);

export function open(ctx: AppContext, args: Record<string, unknown> = {}): DesktopWindow {
  const { wm, fs } = ctx;
  const home = '/home/user';
  const wa = wm.workArea();
  const root = document.createElement('div');
  root.className = 'sd-app sd-gamestudio';
  root.tabIndex = 0;
  root.style.cssText = 'display:flex;flex-direction:column;height:100%;outline:none';
  root.innerHTML = `
    <div class="sd-toolbar" style="gap:8px;flex-wrap:wrap;align-items:center">
      <div class="gs-modes" style="display:flex;gap:4px">
        <button class="sd-btn" data-mode="wall">Wall</button><button class="sd-btn" data-mode="play">Play</button><button class="sd-btn" data-mode="tiles">Tiles</button>
      </div>
      <b class="gs-title" style="margin-left:6px"></b>
      <span class="gs-badge sd-small" style="opacity:.75"></span>
      <span style="flex:1"></span>
      <button class="sd-btn" data-act="refresh" title="Rebuild the level, keep the player and score">⟳ Refresh Scene</button>
      <button class="sd-btn" data-act="pause">⏸</button>
      <button class="sd-btn" data-act="agents" title="Agents over the game (\`)">Agents \`</button>
      <button class="sd-btn" data-act="signals">Signals <span class="gs-sigcount"></span></button>
      <button class="sd-btn" data-act="publish" title="GitHub repository + Pages">Publish</button>
    </div>
    <div class="gs-main" style="position:relative;flex:1;min-height:0;background:#101118;color:#e8e9f0">
      <canvas class="gs-canvas" style="position:absolute;inset:0;width:100%;height:100%;display:block"></canvas>
      <div class="gs-huds" style="position:absolute;inset:0;pointer-events:none"></div>
      <div class="gs-tilebar" style="position:absolute;inset:0;pointer-events:none"></div>
      <div class="gs-overlay" style="position:absolute;left:0;right:0;bottom:0;height:62%;display:none;flex-direction:column;background:rgba(16,17,24,.78);backdrop-filter:blur(2px);border-top:1px solid #333">
        <div class="gs-roles" style="display:flex;gap:2px;padding:4px 6px;flex-wrap:wrap"></div>
        <div class="gs-terms" style="position:relative;flex:1;min-height:0"></div>
      </div>
      <div class="gs-signals" style="position:absolute;top:0;right:0;bottom:0;width:min(440px,60%);display:none;flex-direction:column;background:rgba(16,17,24,.92);border-left:1px solid #333;font:12px/1.45 ui-monospace,monospace">
        <div style="display:flex;gap:6px;padding:6px;align-items:center"><b>Signals</b><span style="flex:1"></span><button class="sd-btn" data-act="send-errors">Send errors to the Errors agent</button></div>
        <div class="gs-siglist" style="flex:1;overflow:auto;padding:0 8px 8px;white-space:pre-wrap"></div>
      </div>
    </div>
    <div class="gs-promptbar" style="display:flex;gap:6px;padding:6px;align-items:center;border-top:1px solid rgba(128,128,128,.25)">
      <span class="gs-picks sd-small" style="min-width:140px;opacity:.8"></span>
      <input class="gs-prompt" placeholder="Describe the game (e.g. a zombie lawnmower where mowing over zombies scores)" style="flex:1;padding:6px 8px;border-radius:6px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font:inherit">
      <select class="gs-size" title="Tiles" style="display:none"><option>4</option><option>6</option><option selected>8</option><option>12</option><option>16</option></select>
      <button class="sd-btn" data-act="go">Go</button>
    </div>`;
  // tabcomputer.com is the Game Studio now; the desktop moved to os.tabcomputer.com, whose storage is its own
  if (/^(www\.)?tabcomputer\.com$/.test(location.hostname)) {
    let seen = false;
    try { seen = !!localStorage.getItem('gamestudio-os-note'); } catch { /* private window */ }
    if (!seen) {
      const note = document.createElement('div');
      note.className = 'sd-small';
      note.style.cssText = 'padding:6px 10px;display:flex;gap:8px;align-items:center;border-bottom:1px solid rgba(128,128,128,.25)';
      note.innerHTML = `<span style="flex:1">tabcomputer.com opens the Game Studio now. Your files and the whole desktop are still here, behind this window (the dock). <a href="https://os.tabcomputer.com/" target="_blank" rel="noopener">os.tabcomputer.com</a> is the desktop on its own; it keeps its own files, separate from this page's.</span><button class="sd-btn" data-act="note-ok">OK</button>`;
      note.querySelector('button')!.addEventListener('click', () => { note.remove(); try { localStorage.setItem('gamestudio-os-note', '1'); } catch { /* ignore */ } });
      root.prepend(note);
    }
  }
  const win = wm.createWindow({ appId: 'gamestudio', title: 'Game Studio', width: Math.min(1100, wa.width - 40), height: Math.min(720, wa.height - 40), content: { kind: 'dom', element: root } });
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const canvas = $<HTMLCanvasElement>('.gs-canvas');
  const huds = $('.gs-huds');
  const tilebar = $('.gs-tilebar');
  const badge = $('.gs-badge');
  const prompt = $<HTMLInputElement>('.gs-prompt');
  const overlay = $('.gs-overlay');
  const sigPanel = $('.gs-signals');
  const sigList = $('.gs-siglist');
  const stage = new S.Stage(canvas, { idleHz: 12, onFrame: () => drawHud() });
  let mode: 'wall' | 'play' | 'tiles' = 'wall';
  let session: S.Session | null = null;
  let audio: AudioContext | null = null;
  const picks: number[] = [];
  let wallGames: Array<{ id: string; title: string; goal: string; game: any }> = [];
  let tiles: Array<{ id: string; dir: string; game: any; pinned?: boolean; promoted?: boolean; trashed?: boolean; changes?: string[] }> = [];
  let generation = 0;
  /** Go → playing: shown for a few seconds */
  let started: { ms: number; at: number } | null = null;

  const ro = new ResizeObserver(() => { stage.layout(); placeTileBar(); });
  ro.observe(canvas);
  stage.start();

  // ── keys: the game's, unless the agents are open or a text field has focus ──
  const typing = (e: Event) => { const t = e.target as HTMLElement; return t?.closest?.('input,textarea,select,.gs-terms') != null; };
  const activeGame = () => stage.tiles[stage.active]?.game ?? session?.game ?? null;
  root.addEventListener('keydown', (e) => {
    if (e.key === '`') { e.preventDefault(); toggleOverlay(); return; }
    if (typing(e) || overlay.style.display === 'flex') return;
    const g = activeGame(); if (!g) return;
    g.input.down.add(e.code);
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  });
  root.addEventListener('keyup', (e) => { const g = activeGame(); g?.input.down.delete(e.code); });
  root.addEventListener('pointerdown', () => {
    if (!audio) { try { audio = new AudioContext(); } catch { /* no audio */ } }
    const g = activeGame(); if (g && audio && g.audio.ctx !== audio) g.audio.setContext(audio);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (stage.tiles.length < 2) return;
    const r = canvas.getBoundingClientRect();
    const i = stage.tileAt(e.clientX - r.left, e.clientY - r.top);
    if (i >= 0 && i !== stage.active) { stage.tiles[stage.active]?.game.input.down.clear(); stage.active = i; placeTileBar(); }
  });
  canvas.addEventListener('click', () => {
    if (mode !== 'wall') return;
    const i = stage.active;
    const at = picks.indexOf(i);
    if (at >= 0) picks.splice(at, 1); else if (picks.length < 3) picks.push(i);
    showPicks();
  });

  function drawHud() {
    // each tile's HUD as text over its corner; the edit badge
    const n = stage.tiles.length;
    if (huds.childElementCount !== n) { huds.innerHTML = ''; for (let i = 0; i < n; i++) { const d = document.createElement('div'); d.style.cssText = 'position:absolute;font:600 12px system-ui;color:#fff;text-shadow:0 1px 2px #000;white-space:pre-wrap;padding:4px 6px'; huds.appendChild(d); } }
    stage.tiles.forEach((t: any, i: number) => {
      const d = huds.children[i] as HTMLElement;
      d.style.left = `${t.rect.x}px`; d.style.top = `${t.rect.y}px`; d.style.maxWidth = `${Math.max(40, t.rect.w - 12)}px`; d.style.overflow = 'hidden';
      const label = mode === 'wall' ? `${wallGames[i]?.title ?? ''}${picks.includes(i) ? `  ✓ ${picks.indexOf(i) === 0 ? 'base' : 'pick'}` : ''}\n` : mode === 'tiles' ? `${tiles[i]?.id ?? ''}${tiles[i]?.pinned ? ' 📌' : ''}${tiles[i]?.promoted ? ' ★' : ''}\n` : '';
      const vals = Object.entries(t.game.hud.values).map(([k, v]) => `${k}: ${typeof v === 'number' ? Math.round((v as number) * 10) / 10 : v}`).join('  ');
      const msg = t.game.hud.messages.at(-1)?.text ?? '';
      const text = `${label}${vals}${msg ? `\n${msg}` : ''}`;
      if (d.textContent !== text) d.textContent = text;
      d.style.outline = i === stage.active && n > 1 ? '2px solid #7ef0c1' : 'none';
    });
    if (session && mode === 'play') {
      const e = session.edits.at(-1);
      const fresh = started && performance.now() - started.at < 6000 ? `playing in ${started.ms} ms · ` : '';
      const txt = `${fresh}${stage.frameTime()} ms/frame${e ? ` · last edit ${e.rel}: ${e.level} ${e.ms} ms` : ''}${session.game.over ? ` · ${session.game.over}` : ''}`;
      if (badge.textContent !== txt) badge.textContent = txt;
    }
  }

  function showPicks() {
    $('.gs-picks').textContent = mode === 'wall'
      ? (picks.length ? picks.map((i, k) => `${k === 0 ? 'base: ' : '+ '}${wallGames[i]?.title}`).join(' ') : 'Click up to 3 games')
      : mode === 'tiles' ? `generation ${generation}: P promote · X trash · L pin (hover a tile)` : (session ? session.dir.replace(home, '~') : '');
  }

  function clearStage() {
    for (const t of stage.tiles) t.game.audio.muted = true;
    stage.clear(); huds.innerHTML = ''; tilebar.innerHTML = ''; stage.active = 0;
  }

  // ── Wall ──
  async function showWall() {
    mode = 'wall'; clearStage(); markMode();
    $('.gs-title').textContent = 'Pick games to start from';
    badge.textContent = 'loading presets…';
    const list = await S.presets();
    wallGames = [];
    for (const p of list) {
      const base = `${S.SITE_GAMES}/presets/${p.id}/`;
      const io = { read: async (rel: string) => { const r = await fetch(base + rel); if (!r.ok) throw new Error(`${rel}: ${r.status}`); return r.text(); }, load: (rel: string, v: number) => import(/* @vite-ignore */ `${base}${rel}?v=${v}`) };
      try {
        const { game } = await S.TG.loadGame(io, { view: stage.makeView(), seed: wallGames.length + 1 });
        const bot = S.TG.botFor(...(String(game.manifest.bot ?? 'auto').split(':').map((x, i) => (i ? { tag: x } : x)) as [string, any]));
        game.opts.beforeStep = (g: any) => { if (stage.tiles[stage.active]?.game !== g) bot(g); };
        stage.add(game);
        wallGames.push({ id: p.id, title: p.title, goal: p.goal, game });
      } catch (e) { console.warn('[gamestudio] preset', p.id, e); }
    }
    stage.layout();
    badge.textContent = `${wallGames.length} games, one WebGL context · hover to play, click to pick`;
    showPicks();
  }

  async function go() {
    if (mode !== 'wall') { if (mode === 'tiles') return nextBatch(); return; }
    if (!picks.length) picks.push(stage.active);
    const t0 = performance.now();
    const ids = picks.map((i) => wallGames[i].id);
    const name = slug(prompt.value || ids.join('-'));
    let dir = `${home}/games/${name}`;
    for (let n = 2; await fs.exists(`${dir}/game.json`); n++) dir = `${home}/games/${name}-${n}`;
    if (ids.length === 1) await S.installPreset(fs, ids[0], dir);
    else {
      const dirs = [];
      for (const id of ids) { const tmp = `/tmp/game-presets/${id}`; if (!(await fs.exists(`${tmp}/game.json`))) await S.installPreset(fs, id, tmp); dirs.push(tmp); }
      await S.combineInto(fs, dir, dirs);
    }
    await S.installSkills(fs, dir);
    await play(dir);
    const ms = Math.round(performance.now() - t0);
    started = { ms, at: performance.now() };
    root.dataset.startMs = String(ms);
    if (prompt.value.trim()) {
      toggleOverlay(true);
      agent('master', `${prompt.value.trim()}\n\n(Picked presets: ${ids.join(', ')}${ids.length > 1 ? '; they are already combined in this folder' : ''}. Read the game-master skill, make the game match the prompt, and test with game test .)`);
    }
    prompt.value = '';
  }

  // ── Play ──
  async function play(dir: string) {
    mode = 'play'; clearStage(); markMode();
    if (session) S.closeSession(session);
    session = await S.openSession(fs, dir, stage, { audioCtx: audio, hudParent: undefined });
    stage.active = 0;
    $('.gs-title').textContent = session.game.manifest.title ?? dir;
    session.onSignal.add((c, l) => addSignal(c, l));
    showPicks();
    root.focus();
  }

  // ── Tiles ──
  async function showTiles() {
    if (!session) { badge.textContent = 'open a game first (Wall → Go)'; return; }
    mode = 'tiles'; markMode();
    if (!tiles.length) { tiles = [{ id: 'original', dir: session.dir, game: null, pinned: true }]; await nextBatch(); }
    else layoutTiles();
  }
  async function nextBatch() {
    const size = Number(($<HTMLSelectElement>('.gs-size')).value);
    const plan = S.TG.nextBatch(tiles, { size, agentSlots: 0, seed: ++generation * 7919, direction: prompt.value });
    const base = session!.dir;
    const next: typeof tiles = [];
    const fps: number[][] = [];
    for (const [k, p] of plan.entries()) {
      if (p.kind === 'pinned') { const t = tiles.find((x) => x.id === p.from[0])!; next.push(t); continue; }
      const parent = tiles.find((x) => x.id === p.from[0]) ?? tiles[0];
      const id = `g${generation}v${k}`;
      const dir = `${base}/.tiles/${id}`;
      let made = false;
      for (let attempt = 0; attempt < 3 && !made; attempt++) {
        const data = await S.loadData(fs, parent.dir);
        if (p.kind === 'cross') {
          const r = await S.combineInto(fs, dir, p.from.map((f: string) => tiles.find((x) => x.id === f)!.dir));
          next.push({ id, dir, game: null, changes: [`cross of ${p.from.join(' + ')}`, ...r.conflicts.slice(0, 1)] }); made = true; break;
        }
        const v = S.TG.cheapVariant(data, p.seed + attempt * 101);
        const files: Record<string, string> = { ...data.files, 'game.json': JSON.stringify(v.data.manifest, null, 2), 'style.json': JSON.stringify(v.data.style, null, 2), 'sfx.js': `export default ${JSON.stringify(v.data.sfx, null, 2)};\n`, 'prefabs.js': `export default ${JSON.stringify(data.prefabs, null, 2)};\n` };
        if (v.data.music) files['music.js'] = `export default ${JSON.stringify(v.data.music, null, 2)};\n`;
        await S.writeFiles(fs, dir, files);
        const t = await S.testGame(fs, dir, { seconds: 10 });
        const fp = S.TG.fingerprint(t.result);
        // stricter first, then looser; the last try fills the slot if it plays without errors
        if (!t.ok || (attempt < 2 && S.TG.tooClose(fp, fps, attempt ? 0.15 : 0.3))) continue;
        fps.push(fp);
        next.push({ id, dir, game: null, changes: v.changes });
        made = true;
      }
    }
    tiles = next;
    await layoutTiles();
  }
  async function layoutTiles() {
    clearStage();
    for (const t of tiles) {
      const { game } = await S.TG.loadGame(S.tabIO(fs, t.dir), { view: stage.makeView(), seed: 1 });
      t.game = game;
      stage.add(game);
    }
    stage.layout();
    placeTileBar();
    showPicks();
    badge.textContent = `${tiles.length} variants · ${stage.frameTime()} ms/frame`;
  }
  function placeTileBar() {
    tilebar.innerHTML = '';
    if (mode !== 'tiles') return;
    stage.tiles.forEach((t: any, i: number) => {
      const tile = tiles[i]; if (!tile) return;
      const bar = document.createElement('div');
      bar.style.cssText = `position:absolute;left:${t.rect.x + 4}px;top:${t.rect.y + t.rect.h - 30}px;display:flex;gap:3px;pointer-events:auto`;
      const b = (label: string, title: string, fn: () => void) => { const x = document.createElement('button'); x.className = 'sd-btn'; x.textContent = label; x.title = title; x.style.cssText = 'padding:1px 6px;font-size:11px;background:rgba(16,17,24,.7);color:#e8e9f0;border-color:rgba(255,255,255,.25)'; x.onclick = (e) => { e.stopPropagation(); fn(); drawHud(); placeTileBar(); }; bar.appendChild(x); };
      b(tile.promoted ? '★' : '☆', 'Promote: breed the next batch from this one', () => { tile.promoted = !tile.promoted; tile.trashed = false; });
      b('✕', 'Trash', () => { tile.trashed = true; tile.promoted = false; t.game.paused = true; });
      b(tile.pinned ? '📌' : '📍', 'Pin: keep it unchanged', () => { tile.pinned = !tile.pinned; });
      b('Keep', 'Open this variant', () => { void play(tile.dir); });
      const note = document.createElement('span');
      note.className = 'sd-small'; note.style.cssText = 'color:#fff;text-shadow:0 1px 2px #000;max-width:220px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
      note.textContent = (tile.changes ?? []).join('; ');
      bar.appendChild(note);
      tilebar.appendChild(bar);
    });
  }
  root.addEventListener('keydown', (e) => {
    if (mode !== 'tiles' || typing(e) || overlay.style.display === 'flex') return;
    const tile = tiles[stage.active]; if (!tile) return;
    if (e.key === 'p' || e.key === 'P') tile.promoted = !tile.promoted;
    else if (e.key === 'x' || e.key === 'X') tile.trashed = true;
    else if (e.key === 'l' || e.key === 'L') tile.pinned = !tile.pinned;
    else return;
    placeTileBar(); drawHud();
  });

  // ── agents over the game ──
  const terms = new Map<string, { pane: HTMLElement; term: ShiroTerminal; tab: HTMLButtonElement; used: number }>();
  const rolesBar = $('.gs-roles');
  for (const role of S.ROLES) {
    const tab = document.createElement('button');
    tab.className = 'sd-btn'; tab.textContent = role; tab.title = `${role}: ${ROLE_FILES[role]}`;
    tab.style.cssText = 'padding:2px 8px;font-size:12px;opacity:.7;background:rgba(255,255,255,.12);color:#e8e9f0;border-color:rgba(255,255,255,.2)';
    tab.onclick = () => agent(role);
    rolesBar.appendChild(tab);
  }
  function toggleOverlay(on?: boolean) {
    const show = on ?? overlay.style.display !== 'flex';
    overlay.style.display = show ? 'flex' : 'none';
    if (show && !terms.size) agent('master');
    if (show) [...terms.values()].sort((a, b) => b.used - a.used)[0]?.term.term.focus(); else root.focus();
  }
  function agent(role: string, firstPrompt?: string) {
    if (!session) { badge.textContent = 'open a game first'; return; }
    let t = terms.get(role);
    if (!t) {
      if (terms.size >= maxAgents()) {
        const lru = [...terms.entries()].sort((a, b) => a[1].used - b[1].used)[0];
        lru[1].term.dispose(); lru[1].pane.remove(); lru[1].tab.style.opacity = '.7'; terms.delete(lru[0]);
        addSignal('agents', `closed the ${lru[0]} agent: at most ${maxAgents()} run at once on this device`);
      }
      const pane = document.createElement('div');
      pane.className = 'sd-term-pane';
      pane.style.cssText = 'position:absolute;inset:0;padding:2px 6px';
      $('.gs-terms').appendChild(pane);
      const shell = ctx.makeShell!();
      shell.cwd = session.dir;
      const term = new ShiroTerminal(pane, shell);
      shell.setTerminal(term);
      try { term.term.options.theme = { ...terminalTheme('dark'), background: '#00000000' }; term.term.options.allowTransparency = true; } catch { /* older xterm */ }
      const tab = [...rolesBar.children].find((b) => b.textContent === role) as HTMLButtonElement;
      t = { pane, term, tab, used: Date.now() };
      terms.set(role, t);
      const sys = `You are the ${role} agent of this tabgame game. Use the tabgame skill and the game-${role} skill. You own: ${ROLE_FILES[role]}. Test every change with: game test .`;
      const p = firstPrompt ? ` ${JSON.stringify(firstPrompt)}` : '';
      term.startPane();
      term.injectInput(`claude --append-system-prompt ${JSON.stringify(sys)}${p}\r`);
    }
    for (const [r, x] of terms) { x.pane.style.display = r === role ? 'block' : 'none'; x.tab.style.opacity = r === role ? '1' : '.85'; }
    t.used = Date.now();
    t.term.term.focus();
  }

  // ── signals ──
  let sigCount = 0;
  function addSignal(channel: string, line: string) {
    const el = document.createElement('div');
    el.style.cssText = `padding:3px 0;border-bottom:1px solid #222;color:${channel === 'errors' ? '#ff9a8a' : channel === 'watches' ? '#9ad7ff' : '#c8c8d0'}`;
    el.textContent = `${channel}: ${line}`;
    sigList.appendChild(el);
    while (sigList.childElementCount > 300) sigList.firstElementChild?.remove();
    sigList.scrollTop = sigList.scrollHeight;
    if (channel === 'errors') $('.gs-sigcount').textContent = String(++sigCount);
  }

  // ── toolbar ──
  function markMode() {
    for (const b of root.querySelectorAll<HTMLButtonElement>('.gs-modes button')) b.style.outline = b.dataset.mode === mode ? '2px solid #7ef0c1' : 'none';
    ($<HTMLSelectElement>('.gs-size')).style.display = mode === 'tiles' ? '' : 'none';
    prompt.placeholder = mode === 'tiles' ? 'Direction for the next batch (e.g. faster and more chaotic)' : mode === 'wall' ? 'Describe the game (e.g. a zombie lawnmower where mowing over zombies scores)' : 'Ask the master agent (or open the agents with `)';
    ($('[data-act=go]')).textContent = mode === 'tiles' ? 'Next batch' : mode === 'wall' ? 'Go' : 'Ask';
  }
  root.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    const m = b.dataset.mode;
    if (m === 'wall') return void showWall();
    if (m === 'play') { if (session) { mode = 'play'; clearStage(); stage.add(session.game); stage.layout(); markMode(); showPicks(); } return; }
    if (m === 'tiles') return void showTiles();
    switch (b.dataset.act) {
      case 'refresh': if (session) { const r = session.game.refresh({ keep: ['player'] }); badge.textContent = `refreshed in ${r.ms} ms`; } break;
      case 'pause': if (session) { session.game.paused = !session.game.paused; b.textContent = session.game.paused ? '▶' : '⏸'; } break;
      case 'agents': toggleOverlay(); break;
      case 'signals': sigPanel.style.display = sigPanel.style.display === 'flex' ? 'none' : 'flex'; sigCount = 0; $('.gs-sigcount').textContent = ''; break;
      case 'send-errors': {
        if (!session) break;
        const lines = session.signals.filter((l) => l.startsWith('errors:')).slice(-12).join('\n');
        if (!lines) { addSignal('agents', 'no errors to send'); break; }
        toggleOverlay(true); agent('errors');
        terms.get('errors')?.term.injectInput(`These errors came from the running game (compressed: one line per kind). Fix them, or filter known noise in signals.json:\n${lines}\r`);
        break;
      }
      case 'publish': if (session) { toggleOverlay(true); agent('master'); terms.get('master')?.term.injectInput('Run `game publish` in this folder and tell me the GitHub Pages address.\r'); } break;
      case 'go': {
        if (mode === 'play' && prompt.value.trim()) { toggleOverlay(true); agent('master'); terms.get('master')?.term.injectInput(`${prompt.value.trim()}\r`); prompt.value = ''; }
        else await go().catch((err) => { badge.textContent = `could not start: ${err?.message ?? err}`; console.error('[gamestudio] go', err); });
        break;
      }
    }
  });
  prompt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ($('[data-act=go]') as HTMLButtonElement).click(); } });

  win.on('close', () => {
    stage.stop(); ro.disconnect();
    for (const t of terms.values()) { try { t.term.dispose(); } catch { /* gone */ } }
    if (session) S.closeSession(session);
    stage.renderer.dispose();
  });
  win.on('focus', () => root.focus());

  const dir = typeof args.dir === 'string' ? args.dir : null;
  if (dir) void play(dir).then(() => { if (args.mode === 'tiles') void showTiles(); });
  else void showWall();
  return win;
}
