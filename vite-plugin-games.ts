/**
 * Game Studio's files at /games/ (docs/GAMESTUDIO.md): the tabgame runtime, the
 * presets, the agents' skills and three.js, served by the dev server and copied
 * into dist/games/ by the build, each with an index.json the tab reads:
 *   /games/runtime/index.json   the runtime's files (published games vendor them)
 *   /games/presets/index.json   [{ id, title, goal, tags, files }]
 *   /games/skills/index.json    the skills' files (installed into a game's .claude/skills)
 *   /games/vendor/three.module.js
 * The tab itself bundles the runtime (src/gamestudio/studio.ts); these are for the
 * wall (presets load as modules from here), `game new`, and `game publish`.
 */
import type { Plugin } from 'vite';
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('.', import.meta.url).pathname;
const walk = (dir: string, skip: (rel: string) => boolean = () => false): string[] => {
  const out: string[] = [];
  const go = (d: string) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      const rel = relative(dir, p);
      if (e.startsWith('.') || skip(rel)) continue;
      if (statSync(p).isDirectory()) go(p); else out.push(rel);
    }
  };
  if (existsSync(dir)) go(dir);
  return out.sort();
};

/** Every served file: url path → { file } or { text }. */
export function gameFiles(): Map<string, { file?: string; text?: string; type: string }> {
  const m = new Map<string, { file?: string; text?: string; type: string }>();
  const type = (p: string) => (p.endsWith('.js') || p.endsWith('.mjs') ? 'text/javascript; charset=utf-8' : p.endsWith('.json') ? 'application/json' : p.endsWith('.md') ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8');
  const runtime = walk(join(root, 'games/runtime'));
  for (const rel of runtime) m.set(`/games/runtime/${rel}`, { file: join(root, 'games/runtime', rel), type: type(rel) });
  m.set('/games/runtime/index.json', { text: JSON.stringify(runtime.filter((r) => r !== 'index.json')), type: 'application/json' });
  const presetsDir = join(root, 'games/presets');
  const list = [];
  for (const id of existsSync(presetsDir) ? readdirSync(presetsDir).sort() : []) {
    const dir = join(presetsDir, id);
    if (!existsSync(join(dir, 'game.json'))) continue;
    const files = walk(dir);
    for (const rel of files) m.set(`/games/presets/${id}/${rel}`, { file: join(dir, rel), type: type(rel) });
    const g = JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8'));
    list.push({ id, title: g.title ?? id, goal: g.goal ?? '', tags: g.tags ?? [], files });
  }
  m.set('/games/presets/index.json', { text: JSON.stringify(list), type: 'application/json' });
  const skills = walk(join(root, 'skills'), (rel) => rel.startsWith('eval'));
  for (const rel of skills) m.set(`/games/skills/${rel}`, { file: join(root, 'skills', rel), type: type(rel) });
  m.set('/games/skills/index.json', { text: JSON.stringify(skills.filter((r) => r.endsWith('SKILL.md'))), type: 'application/json' });
  m.set('/games/vendor/three.module.js', { file: join(root, 'node_modules/three/build/three.module.js'), type: 'text/javascript; charset=utf-8' });
  return m;
}

export function games(): Plugin {
  let outDir = 'dist';
  return {
    name: 'tabcomputer-games',
    configResolved(config) { outDir = config.build.outDir; },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        if (!path.startsWith('/games/')) return next();
        const f = gameFiles().get(path);
        if (!f) return next();
        res.setHeader('content-type', f.type);
        res.end(f.text ?? readFileSync(f.file!));
      });
    },
    closeBundle() {
      let n = 0;
      for (const [path, f] of gameFiles()) {
        const to = join(outDir, path);
        mkdirSync(to.slice(0, to.lastIndexOf('/')), { recursive: true });
        if (f.text !== undefined) writeFileSync(to, f.text); else copyFileSync(f.file!, to);
        n++;
      }
      this.info?.(`games: ${n} files → ${outDir}/games/`);
    },
  };
}
