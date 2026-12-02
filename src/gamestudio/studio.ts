/**
 * Game Studio's core in the tab (docs/GAMESTUDIO.md): games are folders in
 * tabcomputer's file system, run in this page as in-memory modules (no server,
 * no bundler), and every file change goes straight into the running game.
 * The `game` command and the Game Studio window both use this.
 */
import type { FileSystem } from '../filesystem';
import * as TG from '../../games/runtime/index.js';
import { Stage } from '../../games/runtime/stage.js';
import { report } from '../../games/tools/report.js';
import * as TEXTS from '../../games/tools/texts.js';
import { gameInfo } from '../../games/tools/info.js';

export const SITE_GAMES = '/games';
export const ROLES = ['master', 'gameplay', 'art', 'sound', 'music', 'level', 'ui', 'errors', 'watcher'] as const;

const join = (a: string, b: string) => `${a.replace(/\/+$/, '')}/${b.replace(/^\.?\//, '')}`;

/** Read a file of the game folder as text. */
async function readText(fs: FileSystem, path: string): Promise<string> {
  const t = await fs.readFile(path, 'utf8');
  return typeof t === 'string' ? t : new TextDecoder().decode(t);
}

/** loadGame's io on a folder of the tab's files: modules imported from Blob URLs, named for stack traces. */
export function tabIO(fs: FileSystem, dir: string) {
  return {
    read: (rel: string) => readText(fs, join(dir, rel)),
    load: async (rel: string, v: number) => {
      const text = await readText(fs, join(dir, rel));
      const url = URL.createObjectURL(new Blob([`${text}\n//# sourceURL=${join(dir, rel)}?v=${v}\n`], { type: 'text/javascript' }));
      try { return await import(/* @vite-ignore */ url); } finally { URL.revokeObjectURL(url); }
    },
  };
}

/** The presets the site ships: [{ id, title, goal, tags, files }] (public games/presets/index.json). */
export interface PresetInfo { id: string; title: string; goal: string; tags: string[]; files: string[] }
let presetIndex: Promise<PresetInfo[]> | null = null;
export function presets(): Promise<PresetInfo[]> {
  return (presetIndex ??= fetch(`${SITE_GAMES}/presets/index.json`).then((r): Promise<PresetInfo[]> => {
    if (!r.ok) throw new Error(`the site has no game presets (${r.status})`);
    return r.json();
  }).catch((e) => { presetIndex = null; throw e; }));
}

/** Copy a preset (or every file of a folder listing) into `dir` in the tab. */
export async function installPreset(fs: FileSystem, id: string, dir: string): Promise<string[]> {
  const p = (await presets()).find((x) => x.id === id);
  if (!p) throw new Error(`no preset "${id}" (${(await presets()).map((x) => x.id).join(', ')})`);
  await fs.mkdir(dir, { recursive: true });
  for (const rel of p.files) {
    const r = await fetch(`${SITE_GAMES}/presets/${id}/${rel}`);
    if (!r.ok) throw new Error(`${id}/${rel}: ${r.status}`);
    const path = join(dir, rel);
    await fs.mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
    await fs.writeFile(path, await r.text());
  }
  return p.files;
}

/** The skills (skills/ in the repository, served at /games/skills/) into the game's .claude/skills, and a hook that commits each agent turn. */
/** the skills' files, fetched once per page (Game Feed installs them for every job) */
let skillTexts: Promise<Array<[string, string]>> | null = null;
const skillFiles = () => (skillTexts ??= (async () => {
  const r = await fetch(`${SITE_GAMES}/skills/index.json`);
  if (!r.ok) { skillTexts = null; return []; }
  const files: string[] = await r.json();
  const out: Array<[string, string]> = [];
  for (const rel of files) { const t = await fetch(`${SITE_GAMES}/skills/${rel}`); if (t.ok) out.push([rel, await t.text()]); }
  return out;
})());
export async function installSkills(fs: FileSystem, dir: string): Promise<void> {
  const files = await skillFiles();
  if (!files.length) return;
  for (const [rel, text] of files) {
    const path = join(dir, `.claude/skills/${rel}`);
    await fs.mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
    await fs.writeFile(path, text);
  }
  const settings = join(dir, '.claude/settings.json');
  if (!(await fs.exists(settings))) {
    await fs.writeFile(settings, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'game commit --turn' }] }] } }, null, 2) + '\n');
  }
  const md = join(dir, 'CLAUDE.md');
  if (!(await fs.exists(md))) {
    await fs.writeFile(md, TEXTS.CLAUDE_MD);
  }
}

/** A loaded preset or folder as data, for combine and mutate. */
export async function loadData(fs: FileSystem, dir: string) {
  const io = tabIO(fs, dir);
  const manifest = JSON.parse(await io.read('game.json'));
  const mod = async (rel: string) => ((await fs.exists(join(dir, rel))) ? (await io.load(rel, Date.now())).default : undefined);
  const files: Record<string, string> = {};
  for (const rel of ['setup.js', ...(manifest.systems ?? [])]) if (await fs.exists(join(dir, rel))) files[rel] = await io.read(rel);
  const style = (await fs.exists(join(dir, 'style.json'))) ? JSON.parse(await io.read('style.json')) : {};
  return { dir, manifest, files, prefabs: (await mod('prefabs.js')) ?? {}, sfx: (await mod('sfx.js')) ?? {}, music: await mod('music.js'), style };
}

export async function writeFiles(fs: FileSystem, dir: string, files: Record<string, string>): Promise<void> {
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    await fs.mkdir(p.slice(0, p.lastIndexOf('/')), { recursive: true });
    await fs.writeFile(p, text);
  }
}

/** Copy a game folder (not its .claude or .git) */
export async function copyGame(fs: FileSystem, from: string, to: string): Promise<void> {
  const walk = async (rel: string): Promise<void> => {
    for (const name of await fs.readdir(join(from, rel || '.'))) {
      if (!rel && (name === '.claude' || name === '.git')) continue;
      const r = rel ? `${rel}/${name}` : name;
      const st = await fs.stat(join(from, r));
      if (st.isDirectory()) { await fs.mkdir(join(to, r), { recursive: true }); await walk(r); }
      else { await fs.mkdir(join(to, r).slice(0, join(to, r).lastIndexOf('/')), { recursive: true }); await fs.writeFile(join(to, r), await fs.readFile(join(from, r))); }
    }
  };
  await fs.mkdir(to, { recursive: true });
  await walk('');
}

/** Combine games (folders in the tab) into `out`. */
export async function combineInto(fs: FileSystem, out: string, dirs: string[]) {
  const games = [];
  for (const d of dirs) games.push(await loadData(fs, d));
  const r = TG.combine(games[0], games.slice(1));
  await writeFiles(fs, out, r.files);
  return r;
}

/** `game info`: the folder in about 20 lines (games/tools/info.js) */
export async function infoOf(fs: FileSystem, dir: string): Promise<string> {
  const { game } = await TG.loadGame(tabIO(fs, dir), { seed: 1 });
  return gameInfo(game, async (rel: string) => { try { return await readText(fs, join(dir, rel)); } catch { return null; } }, await fs.readdir(dir));
}

/** `game test`: a headless run in this page, reported like play.mjs. */
export async function testGame(fs: FileSystem, dir: string, { seconds = 20, bot = null as string | null, seed = 1 } = {}) {
  const signals: string[] = [];
  // a View with no renderer: meshes and a camera, so the test can say what the player sees at the start
  const loaded = await TG.loadGame(tabIO(fs, dir), { seed, view: new TG.View({ aspect: 16 / 9 }), send: (c: string, l: string) => signals.push(`${c}: ${l}`) });
  const g = loaded.game;
  const look = g.firstLook();
  const [name, tag] = String(bot ?? '').split(':');
  const problems = TG.checkGame(g.manifest, { prefabs: g.prefabs, music: g.audio.score, style: { palette: g.palette }, sfx: g.audio.sfx },
    () => true);
  const t0 = performance.now();
  const stats = g.run(seconds, name ? TG.botFor(name, tag ? { tag } : {}) : TG.defaultBot(g));
  const ms = performance.now() - t0;
  const r = { ...stats, look, problems, hud: Object.entries(g.hud.values).map(([k, v]) => `${k}: ${typeof v === 'number' ? Math.round((v as number) * 10) / 10 : v}`).join('   '), draws: null, programs: null, simSpeed: Math.round((seconds * 1000) / Math.max(ms, 0.001)), signals: signals.slice(-20) };
  return { result: r, text: report(r), ok: !problems.length && !stats.errors.length };
}

// ── open sessions: a running game in a Game Studio window ──

export interface Session {
  dir: string;
  game: any;
  update: (rel: string) => Promise<any>;
  stage: any;
  signals: string[];
  onSignal: Set<(channel: string, line: string) => void>;
  stopWatch: () => void;
  edits: any[];
}
const sessions = new Set<Session>();
let current: Session | null = null;
export const currentSession = () => current;
export const allSessions = () => [...sessions];

/**
 * Run the game in `dir` on a stage (one tile), watching its files: each change
 * goes into the running game (the lightest update that works).
 */
export async function openSession(fs: FileSystem, dir: string, stage: any, opts: { audioCtx?: AudioContext | null; document?: Document; hudParent?: HTMLElement; slot?: number; seed?: number } = {}): Promise<Session> {
  const s: Session = { dir, game: null, update: async () => null, stage, signals: [], onSignal: new Set(), stopWatch: () => {}, edits: [] };
  const loaded = await TG.loadGame(tabIO(fs, dir), {
    view: stage.makeView(), document: opts.document ?? document, hudParent: opts.hudParent, audioCtx: opts.audioCtx ?? null, seed: opts.seed ?? 1, store: browserStore(`tabgame:${dir}`),
    send: (c: string, l: string) => { s.signals.push(`${c}: ${l}`); if (s.signals.length > 400) s.signals.splice(0, 200); for (const fn of s.onSignal) fn(c, l); },
  });
  s.game = loaded.game;
  s.update = async (rel: string) => { const r = await loaded.update(rel); s.edits.push({ rel, ...r, at: Date.now() }); return r; };
  stage.add(s.game, opts.slot === undefined ? {} : { slot: opts.slot });
  // file changes in the folder → the running game, debounced per file
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const prefix = dir.replace(/\/+$/, '') + '/';
  s.stopWatch = fs.onChange((_ev: string, path: string) => {
    if (!path?.startsWith(prefix)) return;
    const rel = path.slice(prefix.length);
    if (rel.startsWith('.') || rel.includes('/.')) return;
    clearTimeout(pending.get(rel));
    pending.set(rel, setTimeout(() => { pending.delete(rel); s.update(rel).catch(() => {}); }, 30));
  });
  sessions.add(s);
  current = s;
  return s;
}
export function closeSession(s: Session) { s.stopWatch(); sessions.delete(s); if (current === s) current = [...sessions].at(-1) ?? null; }
export function focusSession(s: Session) { current = s; }

/** g.saved (best scores...) in localStorage, when the browser allows it */
export const browserStore = (key: string) => ({
  load: () => { try { return localStorage.getItem(key); } catch { return null; } },
  save: (json: string) => { try { localStorage.setItem(key, json); } catch { /* private window */ } },
});

/** A game folder as a static site for GitHub Pages: index.html, the runtime and three.js vendored. */
export async function exportFiles(fs: FileSystem, dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const runtime = await (await fetch(`${SITE_GAMES}/runtime/index.json`)).json() as string[];
  for (const rel of runtime) out[`vendor/tabgame/${rel}`] = await (await fetch(`${SITE_GAMES}/runtime/${rel}`)).text();
  out['vendor/three.module.js'] = await (await fetch(`${SITE_GAMES}/vendor/three.module.js`)).text();
  out['index.html'] = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${(JSON.parse(await readText(fs, join(dir, 'game.json'))).title ?? 'game').replace(/</g, '&lt;')}</title>
<style>html,body{margin:0;height:100%;background:#111;overflow:hidden;touch-action:none;overscroll-behavior:none}canvas{width:100%;height:100%;display:block}#hud{position:fixed;inset:0;pointer-events:none}</style>
<script type="importmap">{"imports":{"three":"./vendor/three.module.js"}}</script>
</head><body><canvas id="c"></canvas><div id="hud"></div>
<script type="module">
import { loadGame, Controls } from './vendor/tabgame/index.js';
import { Stage } from './vendor/tabgame/stage.js';
const stage = new Stage(document.getElementById('c'));
const base = new URL('./', location.href);
const io = { read: async (rel) => { const r = await fetch(new URL(rel, base)); if (!r.ok) throw new Error(rel); return r.text(); }, load: (rel, v) => import(new URL(rel + '?v=' + v, base).href) };
let ctx = null;
addEventListener('pointerdown', () => { ctx ??= new AudioContext(); game.audio.ctx = ctx; game.audio.master = ctx.createGain(); game.audio.master.connect(ctx.destination); }, { once: true });
const key = 'tabgame:' + location.pathname;
const store = { load: () => { try { return localStorage.getItem(key); } catch { return null; } }, save: (j) => { try { localStorage.setItem(key, j); } catch {} } };
const { game } = await loadGame(io, { view: stage.makeView(), document, hudParent: document.getElementById('hud'), store });
game.input.attach(window);
game.controls = new Controls(game, { document, parent: document.getElementById('hud') });
addEventListener('keydown', (e) => { if (e.code === 'KeyR' && game.over) game.restart(); });
stage.add(game);
addEventListener('resize', () => stage.layout());
stage.start();
</script></body></html>
`;
  return out;
}

export { Stage, TG, TEXTS };
