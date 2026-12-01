import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'url';
import path from 'path';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { inlineAssets } from './vite-plugin-inline';
import { hashEngineWasm, versionBlinkEngine } from './vite-plugin-engines';
import { hotswapLiveModules, hotswapSource } from './vite-plugin-hotswap';
import { isogitPackOffMainThread } from './vite-plugin-isogit';
import { siteApps } from './vite-plugin-apps';
import { precompress } from './vite-plugin-precompress';
import { games } from './vite-plugin-games';
import { execSync } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Use './' for relative paths (works with file:// and hosted)
const base = process.env.VITE_BASE_PATH || './';

// Same cross-origin isolation headers as server.mjs, so SharedArrayBuffer works
// under `npm run dev` / `vite preview` too. TABCOMPUTER_ISOLATION=0 turns them off.
const isolationHeaders: Record<string, string> = process.env.TABCOMPUTER_ISOLATION === '0' ? {} : {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

// The commit this build came from, so `doctor` can tell a tab opened before a
// deploy from the current one ('' outside a git checkout)
let buildSha = '';
try { buildSha = execSync('git rev-parse HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* no git */ }

// PGlite (src/postgres/) imports `stream/promises` and `fs/promises` only under
// Node. The Node polyfills turn them into stream-browserify/promises and
// mock/empty.js/promises, which are no files.
const nodeOnly = (): Plugin => ({
  name: 'tabcomputer-node-only',
  enforce: 'pre',
  resolveId(id) {
    return /^(node:)?(stream|fs)\/promises$|\/(stream-browserify|mock\/empty\.js)\/promises$/.test(id) ? path.resolve(__dirname, 'src/postgres/node-only.ts') : null;
  },
});

export default defineConfig({
  base,
  define: { __BUILD_SHA__: JSON.stringify(buildSha) },
  plugins: [
    nodeOnly(),
    nodePolyfills({
      // Enable Buffer polyfill for isomorphic-git
      globals: {
        Buffer: true,
        process: true,
      },
    }),
    isogitPackOffMainThread(),
    inlineAssets(),
    hashEngineWasm(),
    versionBlinkEngine(),
    hotswapLiveModules(__dirname),
    hotswapSource(__dirname, buildSha),
    siteApps(),
    precompress(),
    games(),
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      external: [],
      output: {
        // three.js (the Liquid glass icon set, src/desktop/iconset-glass.ts) is its own chunk
        manualChunks: (id) => (id.includes('/node_modules/three/') ? 'three' : undefined),
      },
    },
  },
  // module workers (src/gui/deb-worker.ts) that import code-split chunks
  worker: {
    format: 'es',
    // the git pack worker (src/git-pack-worker.ts) runs isomorphic-git: Node's Buffer and the build transform
    plugins: () => [nodeOnly(), nodePolyfills({ globals: { Buffer: true, process: true } }), isogitPackOffMainThread()],
  },
  resolve: {},
  server: {
    headers: isolationHeaders,
    fs: {
      allow: ['..'],
    },
  },
  preview: {
    headers: isolationHeaders,
  },
  optimizeDeps: {
    include: ['isomorphic-git', 'http-cache-semantics'],
    // its worker is new URL('./worker.js', import.meta.url): pre-bundling would lose the file
    exclude: ['@ffmpeg/ffmpeg'],
  },
  test: {
    setupFiles: ['./test/setup.ts'],
  },
});
