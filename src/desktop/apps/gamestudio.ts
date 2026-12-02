/**
 * Game Studio (docs/GAMESTUDIO.md): make three.js games with agents, live.
 *   Wall:  the presets, all running, one WebGL context. Hover plays one; click picks
 *          up to three (the first is the base); a prompt and Go makes the game.
 *   Play:  the game in this window. Saving any of its files updates it while it runs.
 *          ` opens the agents beside it (one terminal per role, Claude Code on the page);
 *          a prompt waits until Claude is ready (signed in, at its input) and is saved as PROMPT.md;
 *          the Signals drawer shows errors (compressed) and watches.
 *   Tiles: 4 to 16 variants of the game; promote, trash or pin; a direction; next batch.
 */
import type { AppContext } from '../index';
import type { DesktopWindow } from '../wm';
import { ShiroTerminal } from '../../terminal';
import { terminalTheme } from '../terminal-app';
import * as S from '../../gamestudio/studio';
import { CLAUDE_SIGNIN, CLAUDE_ONWARD, CLAUDE_WORKING, CLAUDE_READY } from '../../gamestudio/claude-screen';

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** A folder name from a prompt: its first few meaningful words ("you are an underground miner…" → "underground-miner") */
const FILLER = new Set(['a', 'an', 'the', 'you', 'are', 'i', 'im', 'want', 'make', 'me', 'game', 'where', 'of', 'in', 'to', 'is', 'it', 'with', 'and', 'that', 'who', 'your', 'be', 'like', 'please', 'create', 'build', 'lets', 'let', 'for', 'on', 'at', 'by', 'from']);
const slug = (s: string) => {
  const words = s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !FILLER.has(w));
  let out = '';
  for (const w of words) { if ((out ? out.length + 1 : 0) + w.length > 28) break; out = out ? `${out}-${w}` : w; if (out.split('-').length >= 4) break; }
  return out || 'game';
};
/** Full screen: the studio over the menu bar and dock (tabcomputer.com); "Desktop" shows the computer behind it */
/** Example prompts for each mode, shown above the empty prompt box; the last is nearest the box */
const SUGGESTIONS: Record<string, string[]> = {
  wall: [
    'a penguin sliding downhill, dodging trees and catching fish',
    'a cozy farm: plant, water and harvest before winter comes',
    'a lighthouse keeper guiding boats past the rocks at night with the beam',
    'a sumo match on an ice platform that shrinks every round',
    'a kart race on a candy track with drifting and boost pads',
    'a spooky first-person maze: find 3 keys to open the locked door',
    'catch falling stars, for a 5-year-old: no way to lose',
    'build walls to slow a slime horde before it reaches the castle',
    'a zombie lawnmower where mowing over zombies scores',
    'mole daddy - invaders are coming into your underground tunnel network. you must protect your family from invaders, dig, set traps, etc',
  ],
  play: [
    'add a boss at the end',
    'make the enemies smarter',
    'add a second level',
    'make hits feel punchier',
    'make it look like candy',
    'add music that speeds up when it gets tense',
    'add a timer and a best score',
    'make it work on my phone',
    'too hard, make it easier',
    'make it harder each wave',
  ],
  tiles: [
    'weirder',
    'night time',
    'bigger levels',
    'more colorful',
    'for a young kid',
    'more enemies',
    'simpler controls',
    'calmer and cozier',
    'fewer rules, more action',
    'faster and more chaotic',
  ],
};

const FULL_CSS = '.sd-win.gs-full.sd-opening{opacity:1!important;transform:none!important}.sd-win.gs-full{transition:none!important}'
  + '.gs-bar button.gs-dot{min-width:0;width:22px;padding:0;border:0;background:none;box-shadow:none;display:inline-flex;align-items:center;justify-content:center}.gs-dot i{display:block;width:13px;height:13px;border-radius:50%;background:#febc2e;box-shadow:inset 0 0 0 .5px rgba(0,0,0,.25)}.gs-dot:hover i{background:#ffcc4d}'
  + '.sd-win.gs-full{position:fixed!important;inset:0!important;width:auto!important;height:auto!important;z-index:100001!important;border-radius:0!important;box-shadow:none!important}.sd-win.gs-full>.sd-titlebar,.sd-win.gs-full>.sd-resize{display:none!important}.sd-win.gs-full .sd-body{border-radius:0!important}'
  // on a phone the studio ends above the home pill's strip, and the prompt bar clears the pill's touch area (44 px tall)
  + '.sd-phone .sd-win.gs-full{top:env(safe-area-inset-top)!important;bottom:var(--sd-pill-h,22px)!important}.sd-phone .sd-win.gs-full .gs-promptbar{padding-bottom:calc(50px - var(--sd-pill-h,22px))!important}';
/** The tiles' overlays: a caption along the bottom of each tile, a tag on picked ones, the hovered one's edge lit */
const SPOT_CSS = '.gs-spot{position:absolute;box-sizing:border-box;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;overflow:hidden;transition:box-shadow .12s;font:600 12px/1.25 system-ui,-apple-system,sans-serif;color:#fff}'
  + '.gs-spot.gs-on{box-shadow:inset 0 0 0 2px rgba(126,240,193,.9)}.gs-spot.gs-picked{box-shadow:inset 0 0 0 3px #ffb347}.gs-spot.gs-picked.gs-on{box-shadow:inset 0 0 0 3px #ffc970}'
  + '.gs-tag{margin:6px;padding:2px 8px;border-radius:8px;background:#ffb347;color:#1d1307;font:800 10.5px/1.4 system-ui,sans-serif;letter-spacing:.06em;visibility:hidden}.gs-spot.gs-tagged .gs-tag{visibility:visible}'
  + '.gs-msg{align-self:center;max-width:86%;text-align:center;white-space:pre-line;font:800 13px/1.25 system-ui,sans-serif;padding:4px 10px;border-radius:8px;background:rgba(8,9,14,.6)}.gs-msg:empty{display:none}'
  + '.gs-cap{align-self:stretch;display:flex;gap:8px;align-items:baseline;padding:16px 8px 6px;background:linear-gradient(rgba(8,9,14,0),rgba(8,9,14,.72));min-width:0}'
  + '.gs-cap b{flex:0 0 auto;max-width:62%;min-width:0;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 2px rgba(0,0,0,.6)}'
  + '.gs-cap span{flex:1 1 auto;min-width:0;text-align:right;font-weight:500;opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}'
  + '.gs-spot.gs-on .gs-cap{background:linear-gradient(rgba(8,9,14,0),rgba(8,9,14,.85))}.gs-loading{opacity:.5}'
  // one game playing: its numbers as a chip top-left, nothing along the bottom (the controls live there)
  + '.gs-single .gs-spot{flex-direction:column-reverse;justify-content:flex-end}.gs-single .gs-cap{align-self:flex-start;margin:8px;padding:3px 10px;border-radius:8px;background:rgba(8,9,14,.55);font-size:14px}.gs-single .gs-cap b{display:none}.gs-single .gs-cap span{opacity:1;font-weight:600}.gs-single .gs-cap span:empty{display:none}.gs-single .gs-cap:has(span:empty){display:none}.gs-single .gs-msg{margin:auto;font-size:22px;padding:10px 20px}';
const ROLE_FILES = S.TEXTS.ROLE_FILES;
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
    <div class="sd-toolbar gs-bar" style="gap:6px;flex-wrap:nowrap;align-items:center;min-width:0">
      <button class="sd-btn" data-act="full"></button>
      <div class="gs-modes" style="display:flex;gap:4px">
        <button class="sd-btn" data-mode="wall">Wall</button><button class="sd-btn" data-mode="play">Play</button><button class="sd-btn" data-mode="tiles">Tiles</button>
      </div>
      <b class="gs-title" style="margin-left:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:30%"></b>
      <span class="gs-badge sd-small" style="opacity:.7;flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></span>
      <span class="gs-status sd-small" style="display:none;padding:2px 8px;border-radius:10px;background:rgba(126,240,193,.16);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:0 1 auto" title="Show the agents"></span>
      <button class="sd-btn gs-playonly" data-act="refresh" title="Refresh Scene: rebuild the level, keep the player and score">⟳</button>
      <button class="sd-btn gs-playonly" data-act="pause" title="Pause">⏸</button>
      <button class="sd-btn gs-playonly" data-act="agents" title="Agents over the game (\`)">Agents</button>
      <button class="sd-btn gs-playonly" data-act="signals" title="Errors and watches from the running game">Signals <span class="gs-sigcount"></span></button>
      <button class="sd-btn gs-playonly" data-act="publish" title="GitHub repository + Pages">Publish</button>
    </div>
    <div class="gs-main" style="display:flex;flex:1;min-height:0;background:#101118;color:#e8e9f0">
     <div class="gs-game" style="position:relative;flex:1;min-width:0">
      <canvas class="gs-canvas" style="position:absolute;inset:0;width:100%;height:100%;display:block"></canvas>
      <div class="gs-huds" style="position:absolute;inset:0;pointer-events:none"></div>
      <div class="gs-tilebar" style="position:absolute;inset:0;pointer-events:none"></div>
      <div class="gs-signals" style="position:absolute;top:0;right:0;bottom:0;width:min(440px,60%);display:none;flex-direction:column;background:rgba(16,17,24,.92);border-left:1px solid #333;font:12px/1.45 ui-monospace,monospace">
        <div style="display:flex;gap:6px;padding:6px;align-items:center"><b>Signals</b><span style="flex:1"></span><button class="sd-btn" data-act="send-errors">Send errors to the Errors agent</button></div>
        <div class="gs-siglist" style="flex:1;overflow:auto;padding:0 8px 8px;white-space:pre-wrap"></div>
      </div>
     </div>
      <div class="gs-overlay" style="display:none;flex-direction:column;width:min(620px,46%);min-width:300px;background:#14151d;border-left:1px solid #333">
        <div style="display:flex;gap:6px;align-items:center;padding:6px 8px 2px"><b class="gs-agenthead" style="flex:1;font-size:12px;opacity:.9"></b><button class="sd-btn" data-act="agents" title="Hide (\`)" style="padding:1px 8px;font-size:12px;background:rgba(255,255,255,.12);color:#e8e9f0;border-color:rgba(255,255,255,.2)">Hide</button></div>
        <div class="gs-roles" style="display:flex;gap:2px;padding:4px 6px;flex-wrap:wrap"></div>
        <div class="gs-terms" style="position:relative;flex:1;min-height:0"></div>
      </div>
    </div>
    <div class="gs-promptbar" style="position:relative;display:flex;gap:6px;padding:6px;align-items:center;border-top:1px solid rgba(128,128,128,.25)">
      <div class="gs-suggest" role="listbox" style="display:none;position:absolute;bottom:100%;z-index:5;max-width:min(640px,calc(100% - 12px));margin-bottom:4px;padding:4px;border-radius:8px;background:#14151d;color:#e8e9f0;border:1px solid rgba(255,255,255,.18);box-shadow:0 6px 24px rgba(0,0,0,.35);font-size:13px"></div>
      <span class="gs-picks sd-small" style="min-width:140px;opacity:.8"></span>
      <input class="gs-prompt" placeholder="Describe the game (e.g. a zombie lawnmower where mowing over zombies scores)" style="flex:1;padding:6px 8px;border-radius:6px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font:inherit">
      <select class="gs-size" title="Tiles" style="display:none"><option>4</option><option>6</option><option selected>8</option><option>12</option><option>16</option></select>
      <button class="sd-btn" data-act="go">Go</button>
    </div>`;
  const win = wm.createWindow({ appId: 'gamestudio', title: 'Game Studio', width: Math.min(1100, wa.width - 40), height: Math.min(720, wa.height - 40), content: { kind: 'dom', element: root } });
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  if (!document.getElementById('gs-full-css')) { const st = document.createElement('style'); st.id = 'gs-full-css'; st.textContent = FULL_CSS + SPOT_CSS; document.head.appendChild(st); }
  const setFull = (on: boolean, init = false) => {
    win.element.classList.toggle('gs-full', on);
    // full screen: a yellow dot (like a window's minimize light) shows the desktop; in a window the title bar has its own lights
    const b = $('[data-act=full]');
    b.classList.toggle('gs-dot', on);
    if (on) b.innerHTML = '<i></i>'; else b.textContent = '⛶';
    b.title = on ? 'Show the desktop behind the studio: your files, a terminal, other apps (os.tabcomputer.com is the desktop on its own)' : 'Full screen: the studio over the whole page';
    b.setAttribute('aria-label', on ? 'Show the desktop' : 'Full screen');
    if (!on && !init && win.state !== 'maximized') win.maximize();
  };
  setFull(args.full === true, true);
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
  /** Bumped by each wall/tiles load: a load that was overtaken (mode changed) drops its games */
  let loadRun = 0;
  /** Names for reserved spots still loading */
  let slotTitles: string[] = [];
  /** Shaders compiled off the frame (KHR_parallel_shader_compile) before a game shows, so its first frame doesn't stall the others */
  const prepare = async (game: any) => { try { await stage.renderer.compileAsync(game.view.scene, game.view.camera); } catch { /* drawn anyway */ } };
  /** Go → playing: shown for a few seconds */
  let started: { ms: number; at: number } | null = null;

  const ro = new ResizeObserver(() => { stage.layout(); placeTileBar(); });
  ro.observe(canvas);
  stage.start();

  // ── keys: the game's, unless the agents are open or a text field has focus ──
  const typing = (e: Event) => { const t = e.target as HTMLElement; return t?.closest?.('input,textarea,select,.gs-terms') != null; };
  const activeGame = () => stage.tiles[stage.active]?.game ?? session?.game ?? null;
  root.addEventListener('keydown', (e) => {
    if (typing(e)) return;
    if (e.key === '`') { e.preventDefault(); toggleOverlay(); return; }
    const g = activeGame(); if (!g) return;
    if (e.code === 'KeyR' && g.over) { g.restart(); return; }
    g.input.down.add(e.code);
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  });
  root.addEventListener('keyup', (e) => { const g = activeGame(); g?.input.down.delete(e.code); });
  // mouse buttons are inputs too (game.json "mouse", "mouse2"), while playing
  canvas.addEventListener('mousedown', (e) => { if (mode === 'play') activeGame()?.input.down.add(`Mouse${e.button}`); });
  addEventListener('mouseup', (e) => { activeGame()?.input.down.delete(`Mouse${e.button}`); });
  canvas.addEventListener('contextmenu', (e) => { if (mode === 'play') e.preventDefault(); });
  root.addEventListener('pointerdown', () => {
    if (!audio) { try { audio = new AudioContext(); } catch { /* no audio */ } }
    const g = activeGame(); if (g && audio && g.audio.ctx !== audio) g.audio.setContext(audio);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (stage.tiles.length < 2) return;
    const r = canvas.getBoundingClientRect();
    const i = stage.tileAt(e.clientX - r.left, e.clientY - r.top);
    if (i >= 0 && i !== stage.active) { stage.tiles[stage.active]?.game.input.down.clear(); stage.active = i; stage.tiles[i]?.game.input.clear(); placeTileBar(); }
  });
  canvas.addEventListener('click', () => {
    if (mode !== 'wall') return;
    const i = stage.active;
    const at = picks.indexOf(i);
    if (at >= 0) picks.splice(at, 1); else if (picks.length < 3) picks.push(i);
    showPicks();
  });

  /** One overlay per spot, the size of its tile: a caption along the bottom (title, then the game's numbers), a tag for picked tiles, the message in the middle */
  const spot = () => {
    const d = document.createElement('div'); d.className = 'gs-spot';
    d.innerHTML = '<span class="gs-tag"></span><div class="gs-msg"></div><div class="gs-cap"><b></b><span></span></div>';
    return d;
  };
  const setText = (el: Element | null, t: string) => { if (el && el.textContent !== t) el.textContent = t; };
  const place = (d: HTMLElement, r: { x: number; y: number; w: number; h: number }) => {
    const v = `${r.x}px,${r.y}px,${r.w}px,${r.h}px`;
    if (d.dataset.r === v) return;
    d.dataset.r = v;
    Object.assign(d.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  };
  const fmt = (v: unknown) => (typeof v === 'number' ? String(Math.round(v * 10) / 10) : String(v));
  function drawHud() {
    const n = stage.tiles.length;
    const spots = Math.max(n, stage.slots);
    if (huds.childElementCount !== spots) { huds.innerHTML = ''; for (let i = 0; i < spots; i++) huds.appendChild(spot()); }
    huds.classList.toggle('gs-single', mode === 'play' || n === 1 && stage.slots <= 1);
    // spots still loading: their name, dimmed, where the game will appear
    const filled = new Set(stage.tiles.map((t: any) => t.slot));
    for (let k = 0, j = n; k < stage.slots && j < spots; k++) {
      if (filled.has(k)) continue;
      const d = huds.children[j++] as HTMLElement; const r = stage.rects[k]; if (!r) continue;
      place(d, r); d.className = 'gs-spot gs-loading';
      setText(d.querySelector('.gs-cap b'), slotTitles[k] ?? ''); setText(d.querySelector('.gs-cap span'), '…'); setText(d.querySelector('.gs-tag'), ''); setText(d.querySelector('.gs-msg'), '');
    }
    stage.tiles.forEach((t: any, i: number) => {
      const d = huds.children[i] as HTMLElement;
      place(d, t.rect);
      const pick = mode === 'wall' ? picks.indexOf(i) : -1;
      const tile = mode === 'tiles' ? tiles[i] : null;
      const tag = pick === 0 ? 'BASE' : pick > 0 ? `+ PICK ${pick}` : tile ? `${tile.pinned ? '📌 ' : ''}${tile.promoted ? '★ ' : ''}${tile.trashed ? '✕' : ''}`.trim() : '';
      const cls = `gs-spot${i === stage.active && n > 1 ? ' gs-on' : ''}${pick >= 0 ? ' gs-picked' : ''}${tag ? ' gs-tagged' : ''}`;
      if (d.className !== cls) d.className = cls;
      setText(d.querySelector('.gs-tag'), tag);
      const title = mode === 'wall' ? wallGames[i]?.title ?? '' : mode === 'tiles' ? tile?.id ?? '' : '';
      setText(d.querySelector('.gs-cap b'), title);
      const vals = Object.entries(t.game.hud.values).slice(0, 4).map(([k, v]) => `${k} ${fmt(v)}`).join(' · ');
      setText(d.querySelector('.gs-cap span'), vals);
      // on a grid of games, the message's first line (GAME OVER), not its "press R"
      const msg = t.game.hud.messages.at(-1)?.text ?? '';
      setText(d.querySelector('.gs-msg'), n > 1 ? msg.split('\n')[0] : msg);
    });
    if (session && mode === 'play') {
      const e = session.edits.at(-1);
      const fresh = started && performance.now() - started.at < 6000 ? `playing in ${started.ms} ms · ` : '';
      const txt = `${fresh}${e ? `edit ${e.rel} in ${e.ms} ms` : ''}`.replace(/ · $/, '');
      if (badge.textContent !== txt) badge.textContent = txt;
      const tip = `${stage.frameTime()} ms/frame${e ? ` · last edit ${e.rel}: ${e.level} ${e.ms} ms` : ''}`;
      if (badge.title !== tip) badge.title = tip;
    }
  }

  function showPicks() {
    $('.gs-picks').textContent = mode === 'wall'
      ? (picks.length ? picks.map((i, k) => `${k === 0 ? 'base: ' : '+ '}${wallGames[i]?.title}`).join(' ') : 'Click up to 3 games')
      : mode === 'tiles' ? `generation ${generation}: P promote · X trash · L pin (hover a tile)` : (session ? session.dir.replace(home, '~') : '');
  }

  function clearStage() {
    for (const t of stage.tiles) t.game.audio.muted = true;
    stage.clear(); huds.innerHTML = ''; tilebar.innerHTML = ''; stage.active = 0; slotTitles = []; loadRun++;
    if (session?.game.controls) { session.game.controls.dispose(); session.game.controls = null; }
  }

  // ── Wall ──
  async function showWall() {
    mode = 'wall'; clearStage(); markMode();
    $('.gs-title').textContent = '';
    badge.textContent = 'loading games…';
    const list = await S.presets();
    const run = ++loadRun;
    wallGames = [];
    // every spot is reserved before anything loads; all files download in parallel, but games are
    // built one per frame (and their shaders compiled off the frame), so no frame carries more than one
    stage.reserve(list.length);
    slotTitles = list.map((p) => p.title);
    const texts = new Map<string, Promise<string>>();
    // the index lists each preset's files: an optional file it doesn't list (bot.js, signals.json) is
    // missing without asking the server, so the console has no 404s
    const has = new Set(list.flatMap((p) => p.files.map((rel) => `${p.id}/${rel}`)));
    const get = (id: string, rel: string) => {
      const k = `${id}/${rel}`;
      if (!has.has(k)) return Promise.reject(new Error(`${k}: not in the preset`));
      if (!texts.has(k)) texts.set(k, fetch(`${S.SITE_GAMES}/presets/${k}`).then((r) => { if (!r.ok) throw new Error(`${k}: ${r.status}`); return r.text(); }));
      return texts.get(k)!;
    };
    for (const p of list) for (const rel of p.files) get(p.id, rel).catch(() => {});
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    const shown: Promise<void>[] = [];
    for (const [slot, p] of list.entries()) {
      await frame();
      if (run !== loadRun) return;
      const io = {
        read: (rel: string) => get(p.id, rel),
        load: async (rel: string, v: number) => {
          const url = URL.createObjectURL(new Blob([`${await get(p.id, rel)}\n//# sourceURL=${S.SITE_GAMES}/presets/${p.id}/${rel}?v=${v}\n`], { type: 'text/javascript' }));
          try { return await import(/* @vite-ignore */ url); } finally { URL.revokeObjectURL(url); }
        },
      };
      try {
        const { game } = await S.TG.loadGame(io, { view: stage.makeView(), seed: slot + 1 });
        const bot = S.TG.defaultBot(game);
        // the wall is to watch: a bot plays each game unless you hover it, and an ended game starts over after 3 s
        let endedAt = -1;
        game.opts.beforeStep = (g: any) => {
          if (g.over) { if (endedAt < 0) endedAt = g.t; else if (g.t - endedAt > 3) { endedAt = -1; g.restart(); } return; }
          if (stage.tiles[stage.active]?.game !== g) bot(g);
        };
        shown.push(prepare(game).then(() => {
          if (run !== loadRun) return;
          stage.add(game, { slot });
          wallGames.push({ id: p.id, title: p.title, goal: p.goal, game });
          badge.textContent = `loading ${wallGames.length}/${list.length}…`;
        }));
      } catch (e) { console.warn('[gamestudio] preset', p.id, e); }
    }
    await Promise.all(shown);
    if (run !== loadRun) return;
    badge.textContent = 'Hover to play · click up to 3 to combine';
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
    const want = prompt.value.trim().replace(/\s+/g, ' ');
    if (want) {
      await fs.writeFile(`${dir}/PROMPT.md`, S.TEXTS.promptFile(want, ids));
      toggleOverlay(true);
      // send, not agent(role, first): opening the panel has already started the master agent
      send('master', S.TEXTS.goMessage(want, ids));
    }
    prompt.value = '';
  }

  // ── Play ──
  async function play(dir: string) {
    mode = 'play'; clearStage(); markMode();
    if (session) S.closeSession(session);
    session = await S.openSession(fs, dir, stage, { audioCtx: audio, hudParent: undefined });
    stage.active = 0;
    attachControls();
    $('.gs-title').textContent = session.game.manifest.title ?? dir;
    session.onSignal.add((c, l) => addSignal(c, l));
    showPicks();
    root.focus();
  }

  /** The game's controls over it (runtime controls.js): the keys card, touch sticks and buttons, Play again */
  function attachControls() {
    if (!session) return;
    session.game.controls?.dispose();
    session.game.controls = new S.TG.Controls(session.game, { document, parent: $('.gs-game') });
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
    const run = loadRun;
    stage.reserve(tiles.length);
    slotTitles = tiles.map((t) => t.id);
    const games = await Promise.all(tiles.map(async (t) => { const { game } = await S.TG.loadGame(S.tabIO(fs, t.dir), { view: stage.makeView(), seed: 1 }); await prepare(game); return game; }));
    if (run !== loadRun) return;
    tiles.forEach((t, i) => { t.game = games[i]; stage.add(games[i], { slot: i }); });
    placeTileBar();
    showPicks();
    badge.textContent = `${tiles.length} variants`;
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
    if (mode !== 'tiles' || typing(e)) return;
    const tile = tiles[stage.active]; if (!tile) return;
    if (e.key === 'p' || e.key === 'P') tile.promoted = !tile.promoted;
    else if (e.key === 'x' || e.key === 'X') tile.trashed = true;
    else if (e.key === 'l' || e.key === 'L') tile.pinned = !tile.pinned;
    else return;
    placeTileBar(); drawHud();
  });

  // ── agents over the game ──
  type Agent = { pane: HTMLElement; term: ShiroTerminal; tab: HTMLButtonElement; used: number; queue: string[]; phase: 'starting' | 'signin' | 'ready' | 'working'; sentAt: number; onward: Set<string>; asked: boolean };
  const terms = new Map<string, Agent>();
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
    requestAnimationFrame(() => { stage.layout(); placeTileBar(); });
  }
  /** Give an agent a message: typed in once Claude is at its input (not over the sign-in or a running turn) */
  function send(role: string, text: string) {
    agent(role);
    const t = terms.get(role); if (!t) return;
    t.queue.push(text.replace(/\s+/g, ' ').trim());
    pump();
  }
  function screen(t: Agent): string {
    const x = t.term.term as any; const b = x.buffer.active; let out = '';
    for (let i = 0; i < x.rows; i++) out += (b.getLine(b.viewportY + i)?.translateToString(true) ?? '') + '\n';
    return out;
  }
  /** Each agent's phase from its screen; queued messages go in when it's ready; the toolbar says what's happening */
  function pump() {
    const now = Date.now();
    for (const t of terms.values()) {
      const text = screen(t);
      const onward = CLAUDE_ONWARD.find(([k, re]) => re.test(text) && !t.onward.has(k));
      if (onward) { t.onward.add(onward[0]); t.term.injectInput('\r'); t.phase = 'starting'; continue; }
      if (CLAUDE_SIGNIN.test(text)) t.phase = 'signin';
      else if (CLAUDE_WORKING.test(text)) t.phase = 'working';
      else if (CLAUDE_READY.test(text)) t.phase = now - t.sentAt < 4000 ? 'working' : 'ready';
      else if (t.phase === 'signin') t.phase = 'starting';
      if (t.phase === 'ready' && t.queue.length) {
        const msg = t.queue.shift()!;
        t.term.injectInput(msg);
        // Enter on its own, so a long message isn't taken as a paste with a newline in it
        setTimeout(() => t.term.injectInput('\r'), 250);
        t.sentAt = now; t.asked = true; t.phase = 'working';
      }
    }
    showStatus();
  }
  const pumpTimer = setInterval(pump, 500);
  function showStatus() {
    const el = $('.gs-status');
    const [role, t] = [...terms.entries()].sort((a, b) => b[1].used - a[1].used)[0] ?? [];
    if (!t) { el.style.display = 'none'; return; }
    const edits = session?.edits.length ?? 0;
    const busy = [...terms.entries()].filter(([, x]) => x.phase === 'working').map(([r]) => r);
    const txt = t.phase === 'signin' ? `Sign in to Claude in the panel${overlay.style.display === 'flex' ? ' →' : ' (click)'}`
      : t.phase === 'starting' ? `Claude (${role}) is starting…${t.queue.length ? ' your prompt goes in when it is ready' : ''}`
      : busy.length ? `Claude (${busy.join(', ')}) is working${edits ? ` · ${edits} live edit${edits === 1 ? '' : 's'}` : '…'}`
      : t.asked ? `Claude is done${edits ? ` · ${edits} live edit${edits === 1 ? '' : 's'}` : ''} · type to it, or play`
      : `Claude (${role}) is ready`;
    el.style.display = '';
    el.style.background = t.phase === 'signin' ? 'rgba(255,190,90,.28)' : busy.length ? 'rgba(126,180,255,.22)' : 'rgba(126,240,193,.16)';
    if (el.textContent !== txt) el.textContent = txt;
    const head = $('.gs-agenthead');
    const h = t.phase === 'signin' ? 'Sign in below; your prompt is kept and goes in after.' : `Claude Code · ${role} · ${session?.dir.replace(home, '~') ?? ''}`;
    if (head.textContent !== h) head.textContent = h;
  }
  const skillsFresh = new Set<string>();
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
      t = { pane, term, tab, used: Date.now(), queue: [], phase: 'starting', sentAt: 0, onward: new Set(), asked: false };
      terms.set(role, t);
      const sys = S.TEXTS.systemPrompt(role);
      term.startPane();
      // the game's skills are the site's current ones (a game made before a skill changed kept the old
      // copy), refreshed once per game per page; then Claude starts. The first message waits in the
      // queue (a sign-in on first use would swallow a prompt given on the command line)
      const dir = session.dir;
      const fresh = skillsFresh.has(dir) ? Promise.resolve() : S.installSkills(fs, dir).then(() => { skillsFresh.add(dir); }, () => {});
      void fresh.then(() => term.injectInput(`claude --model ${S.TEXTS.MODEL} --append-system-prompt ${JSON.stringify(sys)} --disallowedTools ${S.TEXTS.UNUSED_TOOLS.join(' ')}\r`));
    }
    for (const [r, x] of terms) { x.pane.style.display = r === role ? 'block' : 'none'; x.tab.style.opacity = r === role ? '1' : '.85'; }
    if (firstPrompt) t.queue.push(firstPrompt.replace(/\s+/g, ' ').trim());
    t.used = Date.now();
    t.term.term.focus();
    showStatus();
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

  // ── example prompts: hovering (or focusing) the empty prompt box shows ten above it to pick ──
  const suggest = $('.gs-suggest');
  let overSuggest = false, overPrompt = false, hideTimer = 0;
  const renderSuggest = () => {
    // the list reads top to bottom; the last one sits next to the box
    suggest.innerHTML = '';
    for (const text of SUGGESTIONS[mode] ?? SUGGESTIONS.wall) {
      const it = document.createElement('div');
      it.className = 'gs-suggest-item'; it.setAttribute('role', 'option'); it.textContent = text; it.title = text;
      it.style.cssText = 'padding:5px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      it.onmouseenter = () => { it.style.background = 'rgba(126,240,193,.16)'; };
      it.onmouseleave = () => { it.style.background = ''; };
      // mousedown, not click: the box keeps focus, so the menu doesn't blink shut first
      it.onmousedown = (e) => { e.preventDefault(); prompt.value = text; showSuggest(false); prompt.focus(); prompt.setSelectionRange(text.length, text.length); };
      suggest.appendChild(it);
    }
  };
  const showSuggest = (on: boolean) => {
    clearTimeout(hideTimer);
    if (on && !prompt.value.trim()) {
      renderSuggest();
      suggest.style.display = 'block';
      // over the box, but inside the bar on a narrow screen
      const room = (suggest.parentElement as HTMLElement).clientWidth - suggest.offsetWidth - 6;
      suggest.style.left = `${Math.max(6, Math.min(prompt.offsetLeft, room))}px`;
    } else suggest.style.display = 'none';
  };
  const maybeHide = () => { clearTimeout(hideTimer); hideTimer = window.setTimeout(() => { if (!overSuggest && !overPrompt && document.activeElement !== prompt) showSuggest(false); }, 250); };
  prompt.addEventListener('mouseenter', () => { overPrompt = true; showSuggest(true); });
  prompt.addEventListener('mouseleave', () => { overPrompt = false; maybeHide(); });
  prompt.addEventListener('focus', () => showSuggest(true));
  prompt.addEventListener('blur', () => { if (!overSuggest) showSuggest(false); });
  prompt.addEventListener('input', () => showSuggest(!prompt.value.trim()));
  prompt.addEventListener('keydown', (e) => { if (e.key === 'Escape') showSuggest(false); });
  suggest.addEventListener('mouseenter', () => { overSuggest = true; clearTimeout(hideTimer); });
  suggest.addEventListener('mouseleave', () => { overSuggest = false; maybeHide(); });

  // ── toolbar ──
  function markMode() {
    for (const b of root.querySelectorAll<HTMLButtonElement>('.gs-modes button')) b.style.outline = b.dataset.mode === mode ? '2px solid #7ef0c1' : 'none';
    for (const b of root.querySelectorAll<HTMLElement>('.gs-playonly')) b.style.display = mode === 'play' ? '' : 'none';
    ($<HTMLSelectElement>('.gs-size')).style.display = mode === 'tiles' ? '' : 'none';
    prompt.placeholder = mode === 'tiles' ? 'Direction for the next batch (e.g. faster and more chaotic)' : mode === 'wall' ? 'Describe the game (e.g. a zombie lawnmower where mowing over zombies scores)' : 'Ask the master agent (or open the agents with `)';
    ($('[data-act=go]')).textContent = mode === 'tiles' ? 'Next batch' : mode === 'wall' ? 'Go' : 'Ask';
  }
  root.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    const m = b.dataset.mode;
    if (m === 'wall') return void showWall();
    if (m === 'play') { if (session) { mode = 'play'; clearStage(); stage.add(session.game); stage.layout(); attachControls(); markMode(); showPicks(); } return; }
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
        toggleOverlay(true);
        send('errors', `These errors came from the running game (compressed: one line per kind). Fix them, or filter known noise in signals.json: ${lines.split('\n').join(' | ')}`);
        break;
      }
      case 'publish': if (session) { toggleOverlay(true); send('master', 'Run `game publish` in this folder and tell me the GitHub Pages address.'); } break;
      case 'full': setFull(!win.element.classList.contains('gs-full')); break;
      case 'go': {
        if (mode === 'play' && prompt.value.trim()) { toggleOverlay(true); send('master', prompt.value); prompt.value = ''; }
        else await go().catch((err) => { badge.textContent = `could not start: ${err?.message ?? err}`; console.error('[gamestudio] go', err); });
        break;
      }
    }
  });
  prompt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ($('[data-act=go]') as HTMLButtonElement).click(); } });

  $('.gs-status').addEventListener('click', () => toggleOverlay(true));
  // for tests and the console: what the stage holds
  (root as any).__studio = { stage, get session() { return session; }, get mode() { return mode; }, agents: () => [...terms].map(([role, t]) => ({ role, phase: t.phase, queued: [...t.queue], asked: t.asked })) };
  win.on('close', () => {
    clearInterval(pumpTimer);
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
