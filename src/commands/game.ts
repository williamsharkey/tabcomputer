/**
 * game: tabcomputer's Game Studio from the shell (docs/GAMESTUDIO.md). People and
 * agents use the same words: agents' skills call `game test`, `game refresh`...
 *   game                        open the Game Studio (the wall of presets)
 *   game new [PRESET] [DIR]     a new game from a preset (default mower) in DIR (~/games/<preset>)
 *   game combine OUT A B [C..]  combine presets or folders: A is the base, the others add their rules
 *   game open [DIR]             run the game in DIR in a Game Studio window, live
 *   game info [DIR]             the game in about 20 lines: inputs, tunables, systems and what each does, prefabs, level
 *   game test [DIR] [--seconds N] [--bot NAME]   play it headlessly and report (exit 0: no problems, no errors)
 *   game refresh [--keep player,...]             Refresh Scene in the open game
 *   game state | errors | signals | edits        what the open game is doing
 *   game shot [FILE]            a PNG of the open game (default /tmp/game-shot.png)
 *   game pause | resume | step [N]
 *   game commit [--turn] [-m MSG]                commit the game folder (the agents' Stop hook runs --turn)
 *   game publish [NAME]         a GitHub repository with the game playable on GitHub Pages
 */
import type { Command } from './index';

const USAGE = `Usage: game [new|combine|open|test|refresh|state|errors|signals|edits|shot|pause|resume|step|commit|publish] ...
  game                         the Game Studio: pick presets, write a prompt, play while agents edit
  game new [PRESET] [DIR]      a new game from a preset (game new --list shows them)
  game combine OUT A B [C...]  combine presets or folders; A is the base
  game open [DIR]              run the game in DIR, live: saving a file updates it
  game info [DIR]              the game in about 20 lines (read this before the files)
  game undo [DIR]              back to before the last agent turn (again: further back)
  game test [DIR] [--seconds N] [--bot auto|wander|idle|seek:TAG|game]
  game refresh [--keep player] rebuild the level, keeping the named tags and the score
  game state|errors|signals|edits, game shot [FILE], game pause|resume|step [N]
  game commit [-m MSG], game publish [NAME]
`;

const resolve = (cwd: string, p: string, home: string) => (p.startsWith('/') ? p : p.startsWith('~') ? home + p.slice(1) : `${cwd.replace(/\/+$/, '')}/${p}`).replace(/\/\.$/, '').replace(/\/+$/, '');

export const gameCmd: Command = {
  name: 'game',
  description: 'Game Studio: make three.js games with presets, live editing and agents',
  async exec(ctx) {
    const a = [...ctx.args];
    const sub = a.shift() ?? '';
    const home = ctx.env.HOME || '/home/user';
    const say = (s: string) => { ctx.stdout += s.endsWith('\n') ? s : s + '\n'; };
    const fail = (s: string, code = 1) => { ctx.stderr += `game: ${s}\n`; return code; };
    const opt = (name: string) => { const i = a.indexOf(`--${name}`); if (i < 0) return null; const v = a[i + 1]; a.splice(i, 2); return v ?? ''; };
    const flag = (name: string) => { const i = a.indexOf(`--${name}`); if (i < 0) return false; a.splice(i, 1); return true; };
    const S = await import('../gamestudio/studio');
    const session = () => S.currentSession();
    const needOpen = () => fail('no game is open: `game open DIR` first (or open one in the Game Studio)');

    if (sub === 'help' || sub === '-h' || sub === '--help') { ctx.stdout = USAGE; return 0; }

    if (sub === '' || sub === 'open' || sub === 'wall' || sub === 'tiles') {
      const { getDesktop } = await import('../desktop/wm');
      const desk = getDesktop();
      if (!desk) return fail('the Game Studio needs the desktop');
      const dir = sub === 'open' ? resolve(ctx.cwd, a[0] ?? '.', home) : undefined;
      if (dir && !(await ctx.fs.exists(`${dir}/game.json`))) return fail(`${dir} has no game.json (game new makes one)`);
      await desk.openApp('gamestudio', { dir, mode: sub === 'tiles' ? 'tiles' : dir ? 'play' : 'wall' });
      return 0;
    }

    if (sub === 'new') {
      if (a[0] === '--list') { for (const p of await S.presets()) say(`${p.id.padEnd(8)} ${p.title}: ${p.goal}`); return 0; }
      const id = a[0] ?? 'mower';
      const dir = resolve(ctx.cwd, a[1] ?? `~/games/${id}`, home);
      if (await ctx.fs.exists(`${dir}/game.json`)) return fail(`${dir} already has a game`);
      const files = await S.installPreset(ctx.fs, id, dir);
      await S.installSkills(ctx.fs, dir);
      say(`${dir}: ${files.length} files from the ${id} preset, with the agents' skills.\nNext: game open ${dir}   (or cd ${dir} && claude)`);
      return 0;
    }

    if (sub === 'combine') {
      if (a.length < 3) return fail('usage: game combine OUT A B [C...]', 2);
      const out = resolve(ctx.cwd, a[0], home);
      const ids = (await S.presets()).map((p) => p.id);
      const dirs: string[] = [];
      for (const x of a.slice(1)) {
        if (ids.includes(x) && !x.includes('/')) { const tmp = `/tmp/game-presets/${x}`; if (!(await ctx.fs.exists(`${tmp}/game.json`))) await S.installPreset(ctx.fs, x, tmp); dirs.push(tmp); }
        else dirs.push(resolve(ctx.cwd, x, home));
      }
      const r = await S.combineInto(ctx.fs, out, dirs);
      await S.installSkills(ctx.fs, out);
      say(`${r.manifest.title} → ${out}: ${r.manifest.systems.length} systems`);
      for (const c of r.conflicts) say(`  conflict: ${c}`);
      return 0;
    }

    if (sub === 'info') {
      const dir = resolve(ctx.cwd, a[0] ?? '.', home);
      try { say(await S.infoOf(ctx.fs, dir)); return 0; } catch (e) { return fail(`could not load ${dir}: ${(e as Error)?.message ?? e}`, 2); }
    }

    if (sub === 'test') {
      const seconds = Number(opt('seconds') ?? 20);
      const bot = opt('bot');
      const json = flag('json');
      const dir = resolve(ctx.cwd, a[0] ?? '.', home);
      try {
        const r = await S.testGame(ctx.fs, dir, { seconds, bot });
        say(json ? JSON.stringify(r.result) : r.text);
        return r.ok ? 0 : 1;
      } catch (e) {
        return fail(`could not load ${dir}: ${(e as Error)?.message ?? e}`, 2);
      }
    }

    if (sub === 'commit') {
      const turn = flag('turn');
      const msg = opt('m') ?? (turn ? 'an agent turn' : 'game: changes');
      const dir = resolve(ctx.cwd, a[0] ?? '.', home);
      if (!(await ctx.fs.exists(`${dir}/game.json`))) return turn ? 0 : fail(`${dir} has no game.json`);
      const sh = ctx.shell.fork(); sh.cwd = dir;
      let out = '';
      const run = (line: string) => sh.execute(line, (s: string) => { out += s; }, (s: string) => { out += s; });
      if (!(await ctx.fs.exists(`${dir}/.git`))) await run('git init -q && git add -A && git commit -q -m "game: start"');
      await run('git add -A');
      const code = await run(`git diff --cached --quiet || git commit -q -m ${JSON.stringify(msg)}`);
      if (!turn) say(out.trim() || 'committed');
      return turn ? 0 : code;
    }

    if (sub === 'undo') {
      // back to before the last agent turn (games/tools/undo.js): pending edits are committed first, so they can be undone too
      const dir = resolve(ctx.cwd, a[0] ?? '.', home);
      if (!(await ctx.fs.exists(`${dir}/.git`))) return fail('nothing to undo: this game has no history yet');
      const sh = ctx.shell.fork(); sh.cwd = dir;
      let out = '';
      const run = (line: string) => { out = ''; return sh.execute(line, (s: string) => { out += s; }, (s: string) => { out += s; }); };
      await run('git add -A');
      await run('git diff --cached --quiet || git commit -q -m "game: changes"');
      const { pickUndo, UNDO_LOG } = await import('../../games/tools/undo.js');
      await run(UNDO_LOG);
      const hash = pickUndo(out);
      if (!hash) return fail('nothing to undo: no agent turn to go back from');
      const code = await run(`git revert --no-edit ${hash}`);
      if (code !== 0) { await run('git revert --abort'); return fail(`could not undo ${hash.slice(0, 7)}: a later change touches the same lines`); }
      say(`undone: the game is back to before the last change (${hash.slice(0, 7)}); it updates by itself. game undo again goes back further.`);
      return 0;
    }

    if (sub === 'publish') {
      const dir = resolve(ctx.cwd, '.', home);
      if (!(await ctx.fs.exists(`${dir}/game.json`))) return fail(`${dir} has no game.json: run it in the game's folder`);
      const name = a[0] ?? JSON.parse(String(await ctx.fs.readFile(`${dir}/game.json`, 'utf8'))).id;
      const site = await S.exportFiles(ctx.fs, dir);
      // the playable site in docs/: the game's own files next to index.html
      const files: Record<string, string> = { ...Object.fromEntries(Object.entries(site).map(([k, v]) => [`docs/${k}`, v])) };
      const walk = async (rel: string) => {
        for (const e of await ctx.fs.readdir(`${dir}/${rel}`)) {
          const r = rel ? `${rel}/${e}` : e;
          if (r.startsWith('.') || r.startsWith('docs') || r === 'CLAUDE.md') continue;
          const st = await ctx.fs.stat(`${dir}/${r}`);
          if (st.type === 'dir') await walk(r);
          else files[`docs/${r}`] = String(await ctx.fs.readFile(`${dir}/${r}`, 'utf8'));
        }
      };
      await walk('');
      await S.writeFiles(ctx.fs, dir, files);
      const sh = ctx.shell.fork(); sh.cwd = dir;
      let out = '';
      const run = (line: string) => sh.execute(line, (s: string) => { out += s; ctx.stdout += s; }, (s: string) => { out += s; ctx.stderr += s; });
      if (!(await ctx.fs.exists(`${dir}/.git`))) await run('git init -q');
      await run('git add -A');
      await run('git diff --cached --quiet || git commit -q -m "game: publish"');
      say(`Creating github.com/<you>/${name} ...`);
      if (await run(`gh repo create ${name} --public --source . --push`) !== 0) return fail('gh repo create failed (gh auth login first?)');
      await run(`gh api -X POST repos/{owner}/${name}/pages -f "source[branch]=main" -f "source[path]=/docs"`);
      say(`Published. GitHub Pages takes about a minute; then the game is at https://<you>.github.io/${name}/`);
      return 0;
    }

    // the open game
    const s = session();
    if (!s) return needOpen();
    const g = s.game;
    switch (sub) {
      case 'refresh': {
        const keep = (opt('keep') ?? 'player').split(',').filter(Boolean);
        const r = g.refresh({ keep });
        say(`refreshed in ${r.ms} ms: ${r.entities} entities, kept ${r.kept} (${keep.join(', ')})`);
        return 0;
      }
      case 'state': say(JSON.stringify(g.stats(), null, 2)); return 0;
      case 'errors': {
        const errs = [...g.signals.groups.values()];
        if (!errs.length) { say('no errors or warnings'); return 0; }
        for (const e of errs) say(`[${e.kind} ×${e.count}] ${e.example}${e.frames[0] ? ` @ ${e.frames[0]}` : ''}  #${e.key}`);
        return 0;
      }
      case 'signals': say(s.signals.slice(-(Number(a[0]) || 30)).join('\n') || 'nothing yet'); return 0;
      case 'edits': say(s.edits.slice(-20).map((e: any) => `${e.rel}: ${e.level} ${e.ms} ms${e.error ? ` (${e.error})` : ''}`).join('\n') || 'no edits yet'); return 0;
      case 'pause': g.paused = true; say('paused'); return 0;
      case 'resume': g.paused = false; say('running'); return 0;
      case 'step': { const n = Number(a[0] ?? 1); for (let i = 0; i < n; i++) g.step(); say(`stepped ${n}: t=${g.t.toFixed(2)}s`); return 0; }
      case 'shot': {
        const file = resolve(ctx.cwd, a[0] ?? '/tmp/game-shot.png', home);
        const blob = await s.stage.shot(s.stage.tiles.findIndex((t: any) => t.game === g));
        if (!blob) return fail('could not capture the game');
        await ctx.fs.writeFile(file, new Uint8Array(await blob.arrayBuffer()));
        say(file);
        return 0;
      }
      default:
        ctx.stderr = USAGE;
        return 2;
    }
  },
};
