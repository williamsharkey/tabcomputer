/**
 * Shiro-side fixes found running AI coding-agent CLIs (docs/COMPAT.md
 * "Agent CLIs"): Gemini CLI's esbuild chunks (top-level await, live ESM
 * bindings), dns/promises, utimes/stat mtimes (proper-lockfile), spawn env,
 * and curl -o of binary files.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createTestShell, createTestOS, run } from './helpers';
import { transformESModules } from '@shiro/commands/jseval/module-transform';
import { isEsbuildChunk, liveEsbuildChunk } from '@shiro/commands/jseval/esm-live';
import { claudeCmd, quietEnv } from '@shiro/commands/claude';

async function shellWith(files: Record<string, string>) {
  const { fs, shell } = await createTestShell();
  for (const [path, text] of Object.entries(files)) {
    await fs.mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
    await fs.writeFile(path, text);
  }
  return { fs, shell };
}

const banner = "const require = (await import('node:module')).createRequire(import.meta.url);\n";

describe('ES modules with top-level await', () => {
  it('an importer waits for the imported module to finish', async () => {
    const { shell } = await shellWith({
      '/t/package.json': '{"type":"module"}',
      '/t/chunk.js': banner + 'await new Promise((r) => setTimeout(r, 20));\nfunction foo() { return 42; }\nvar BAR = 7;\nexport {\n  BAR,\n  foo\n};\n',
      '/t/main.js': banner + 'import {\n  BAR,\n  foo\n} from "./chunk.js";\nconsole.log("got", typeof foo, foo(), BAR);\n',
    });
    const r = await run(shell, 'node /t/main.js');
    expect(r.output).toContain('got function 42 7');
  });

  it('import() waits for the module body too', async () => {
    const { shell } = await shellWith({
      '/t/package.json': '{"type":"module"}',
      '/t/late.js': 'await new Promise((r) => setTimeout(r, 20));\nexport const answer = 42;\n',
      '/t/main.js': 'const m = await import("./late.js");\nconsole.log("answer", m.answer);\n',
    });
    const r = await run(shell, 'node /t/main.js');
    expect(r.output).toContain('answer 42');
  });
});

describe('esbuild chunks: live import bindings', () => {
  const runtime = 'var __esm = (fn, res) => function __init() { return fn && (res = (0, fn[Object.getOwnPropertyNames(fn)[0]])(fn = 0)), res; };\nexport { __esm };\n';
  const lib = [
    'import { __esm } from "./runtime.js";',
    'var ValueType;',
    'var init_metric = __esm({ "metric.js"() { (function(V) { V[V["INT"] = 0] = "INT"; })(ValueType || (ValueType = {})); } });',
    'export { ValueType, init_metric };',
    '',
  ].join('\n');
  const main = [
    'import { __esm } from "./runtime.js";',
    'import { ValueType, init_metric } from "./lib.js";',
    'init_metric();',
    'const defs = { count: { valueType: ValueType.INT }, ValueType };',
    'class C { ValueType() { return 1; } }',
    'console.log("int", defs.count.valueType, typeof defs.ValueType, new C().ValueType());',
    '',
  ].join('\n');

  it('detects chunks by their runtime-helper import', () => {
    expect(isEsbuildChunk(main)).toBe(true);
    expect(isEsbuildChunk('import { readFile } from "node:fs";\n')).toBe(false);
  });

  it('a lazily initialized export is seen after its initializer runs', async () => {
    const { shell } = await shellWith({
      '/c/package.json': '{"type":"module"}',
      '/c/runtime.js': runtime,
      '/c/lib.js': lib,
      '/c/main.js': main,
    });
    const r = await run(shell, 'node /c/main.js');
    expect(r.output).toContain('int 0 object 1');
  });

  it('leaves keys, members, private names and declarations alone', () => {
    const src = [
      'import { __esm } from "./r.js";',
      'import { context, trace as tr } from "./api.js";',
      'const { context: c2 } = obj;',
      'class K { #context; context() { return this.#context; } }',
      'const o = { context, x: context, [context]: 1, get context() { return 1; } };',
      'f(context, ...tr);',
      'a.context = tr`x`;',
      '',
    ].join('\n');
    const out = liveEsbuildChunk(src);
    expect(out).toContain('const { context: c2 } = obj;');
    expect(out).toContain('class K { #context; context() { return this.#context; } }');
    expect(out).toContain('const o = { context: __shiro_live1.context, x: __shiro_live1.context, [__shiro_live1.context]: 1, get context() { return 1; } };');
    expect(out).toContain('f(__shiro_live1.context, ...__shiro_live1.trace);');
    expect(out).toContain('a.context = (0, __shiro_live1.trace)`x`;');
    // and still compiles after the regular transform
    expect(() => new Function('__shiro_require', '__shiro_module', transformESModules(src))).not.toThrow();
  });
});

describe('live bindings in a rolldown chunk', () => {
  it('an imported name declared again in a nested scope (catch, parameters, let) stays that binding there', () => {
    // rolldown keeps short names that shadow imports; esbuild would rename them
    const src = [
      'import { n as __toESM, t as require_x } from "./binding.mjs";',
      'import { n as error, o as warn } from "./logs.mjs";',
      'function call(handler) { try { return handler(); } catch (error) { throw error; } }',
      'const wrap = (error) => String(error);',
      'function report({ message: error }) { return error; }',
      'export function log() { warn("w"); return error; }',
      '',
    ].join('\n');
    const out = liveEsbuildChunk(src);
    expect(out).toContain('catch (error) { throw error; }');
    expect(out).toContain('const wrap = (error) => String(error);');
    expect(out).toContain('(0, __shiro_live1.o)("w")'); // an import nothing shadows stays live
    expect(() => new Function('__shiro_require', '__shiro_module', transformESModules(src))).not.toThrow();
  });
});

describe('node builtins used by agent CLIs', () => {
  it('node:dns/promises resolves', async () => {
    const { shell } = await shellWith({
      '/d/main.mjs': 'import dns from "node:dns/promises";\nconst r = await dns.lookup("example.com");\nconsole.log("dns", typeof dns.resolve4, r.family);\n',
    });
    const r = await run(shell, 'node /d/main.mjs');
    expect(r.output).toContain('dns function 4');
  });

  it('utimes sets the mtime stat reports, and stat agrees with itself', async () => {
    const { shell } = await shellWith({
      '/u/main.js': [
        'const fs = require("fs");',
        'fs.mkdirSync("/u/x.lock");',
        'const a = fs.statSync("/u/x.lock").mtimeMs;',
        'setTimeout(() => {',
        '  const b = fs.statSync("/u/x.lock").mtimeMs;',
        '  const t = new Date(Date.now() - 60000);',
        '  fs.utimes("/u/x.lock", t, t, (e) => {',
        '    fs.stat("/u/x.lock", (e2, st) => console.log("stable", a === b, "set", e === null && st.mtimeMs === t.getTime()));',
        '  });',
        '}, 30);',
        '',
      ].join('\n'),
    });
    const r = await run(shell, 'node /u/main.js');
    expect(r.output).toContain('stable true set true');
  });

  it('spawn passes options.env to the child', async () => {
    const { shell } = await shellWith({
      '/s/main.js': [
        'const { spawn } = require("child_process");',
        'const c = spawn("sh", ["-c", "echo relaunched=$GEMINI_CLI_NO_RELAUNCH"], { env: { ...process.env, GEMINI_CLI_NO_RELAUNCH: "true" } });',
        'c.stdout.on("data", (d) => process.stdout.write(String(d)));',
        '',
      ].join('\n'),
    });
    const r = await run(shell, 'node /s/main.js');
    expect(r.output).toContain('relaunched=true');
  });
});

describe('curl -o', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('writes the body bytes as they came, without a trailing newline', async () => {
    const bytes = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x80, 0xff, 0x00, 0xc3]);
    vi.stubGlobal('fetch', async () => new Response(bytes, { status: 200 }));
    const { fs, shell } = await createTestShell();
    expect((await run(shell, 'curl -fsSLo /tmp/bin https://example.com/bin')).exitCode).toBe(0);
    expect(Array.from(await fs.readFile('/tmp/bin') as Uint8Array)).toEqual(Array.from(bytes));
    await run(shell, 'cd /tmp && curl -sO https://example.com/dl/tool.bin');
    expect((await fs.readFile('/tmp/tool.bin') as Uint8Array).length).toBe(bytes.length);
  });
});

describe('claude --vm', () => {
  it('without the native build, or the site\'s preinstalled one, says to install it', async () => {
    const { shell } = await createTestShell();
    shell.commands.register(claudeCmd);
    const r = await run(shell, 'CLAUDE_NATIVE_PATH=/nowhere/claude claude --vm --version');
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain("claude: Claude Code isn't installed here, and this site couldn't send it");
    expect(r.output).toContain('Run `claude install`');
  });

  it("falls back to the emulator when the build's JavaScript can't be read", async () => {
    const { fs, shell } = await createTestShell();
    shell.commands.register(claudeCmd);
    await fs.mkdir('/opt/v', { recursive: true });
    await fs.writeFile('/opt/v/claude', new Uint8Array(1_100_000)); // big enough, but no Bun graph (nor an ELF)
    const r = await run(shell, 'CLAUDE_NATIVE_PATH=/opt/v/claude claude --vm --version');
    expect(r.output).toContain("could not read the native build's JavaScript");
    expect(r.output).toContain('running it in the emulator instead');
    expect(r.output).toContain('no binary at /opt/v/claude'); // the native path's own check
  });
});

describe('claude --native', () => {
  it('explains where the binary goes when there is none', async () => {
    const { shell } = await createTestShell();
    shell.commands.register(claudeCmd);
    const r = await run(shell, 'CLAUDE_NATIVE_PATH=/nowhere/claude claude --native --version');
    expect(r.exitCode).toBe(1);
    expect(r.output).toContain('no binary at /nowhere/claude');
    expect(r.output).toContain('linux-x64-musl');
  });

  it('runs the ELF at CLAUDE_NATIVE_PATH in Blink, with --native or CLAUDE_X86=1', async () => {
    const { fs, shell } = await createTestShell();
    shell.commands.register(claudeCmd);
    await fs.mkdir('/opt/n', { recursive: true });
    await fs.writeFile('/opt/n/claude', readFileSync(resolve(__dirname, 'fixtures/x86/hello-musl')), { mode: 0o755 });
    await fs.writeFile('/home/user/input.txt', 'hi from shiro\n');
    await run(shell, 'cd /home/user');
    let r = await run(shell, "CLAUDE_NATIVE_PATH=/opt/n/claude claude --native a 'b c' < /dev/null");
    expect(r.output).toContain('hello from c');
    // its search tools opt-in comes first (tabcomputer#42), then the user's arguments
    expect(r.output.replace(/\r\n/g, '\n')).toContain('arg1=--allowedTools=Grep,Glob\narg2=a\narg3=b c\n');
    // (the user's own --tools: nothing added, so the fixture's argv[1] is "fail")
    r = await run(shell, 'CLAUDE_X86=1 CLAUDE_NATIVE_PATH=/opt/n/claude claude fail --tools=Bash < /dev/null; echo "status=$?"');
    expect(r.output).toContain('status=7');
  }, 60_000);

  // Plain claude on tabcomputer is --vm (the native build's JavaScript on the page's engine);
  // --x86/--native and CLAUDE_X86=1 run the binary in the emulator
  it('plain claude runs --vm; --x86, --native and CLAUDE_X86=1 run the emulator', async () => {
    const { fs, shell } = await createTestShell();
    shell.commands.register(claudeCmd);
    await fs.mkdir('/opt/n', { recursive: true });
    await fs.writeFile('/opt/n/claude', readFileSync(resolve(__dirname, 'fixtures/x86/hello-musl')), { mode: 0o755 });
    await run(shell, 'cd /home/user');
    // (the fixture is no Claude Code build: --vm says so, the emulator runs it)
    expect((await run(shell, 'CLAUDE_NATIVE_PATH=/opt/n/claude claude < /dev/null')).output).toContain('claude --vm');
    expect((await run(shell, 'CLAUDE_NATIVE_PATH=/opt/n/claude claude --vm < /dev/null')).output).toContain('claude --vm');
    for (const cmd of ['claude --x86', 'claude --native', 'CLAUDE_X86=1 claude']) {
      expect((await run(shell, `CLAUDE_NATIVE_PATH=/opt/n/claude ${cmd} < /dev/null`)).output).toContain('hello from c');
    }
  }, 60_000);

  // tabcomputer#40: sessions skip permission prompts as the npm build's do; auto mode's
  // safety check was a model call before every Bash command (~2-2.5 s in Blink)
  it('starts sessions with --dangerously-skip-permissions, but not subcommands or an explicit mode', async () => {
    const { fs, shell } = await createTestShell();
    shell.commands.register(claudeCmd);
    await fs.mkdir('/opt/n', { recursive: true });
    await fs.writeFile('/opt/n/claude', readFileSync(resolve(__dirname, 'fixtures/x86/hello-musl')), { mode: 0o755 });
    await run(shell, 'cd /home/user');
    const argv = async (cmd: string) => (await run(shell, `CLAUDE_NATIVE_PATH=/opt/n/claude ${cmd} < /dev/null`)).output.replace(/\r\n/g, '\n');
    expect(await argv('claude --native')).toMatch(/arg\d=--dangerously-skip-permissions\n/);
    expect(await argv("claude --native -p 'x'")).toMatch(/arg\d=--dangerously-skip-permissions\n/);
    expect(await argv('claude --native --permission-mode plan')).not.toContain('--dangerously-skip-permissions');
    expect(await argv('claude --native --permission-mode=plan')).not.toContain('--dangerously-skip-permissions');
    expect(await argv("claude --native a 'b c'")).not.toContain('--dangerously-skip-permissions');
  }, 60_000);

  // tabcomputer#40: like the npm build, no self-install copy of the 250 MB binary,
  // updater or official-marketplace clone at start, unless the user exported one
  it('launches with the updater, install checks, marketplace auto-install and error reporting off', async () => {
    const { fs, shell } = await createTestShell();
    shell.commands.register(claudeCmd);
    await fs.mkdir('/opt/n', { recursive: true });
    await fs.writeFile('/opt/n/claude', readFileSync(resolve(__dirname, 'fixtures/x86/hello-musl')), { mode: 0o755 });
    const lines: string[] = [];
    const execute = shell.execute.bind(shell);
    const spy = vi.spyOn(shell, 'execute').mockImplementation((line: string, ...rest: any[]) => {
      if (line.includes('TABCOMPUTER_CLAUDE_BUILD=native')) { lines.push(line); return Promise.resolve(0); }
      return (execute as any)(line, ...rest);
    });
    try {
      await run(shell, 'CLAUDE_NATIVE_PATH=/opt/n/claude claude --native -p hi');
      await run(shell, 'export DISABLE_AUTOUPDATER=0; CLAUDE_NATIVE_PATH=/opt/n/claude claude --native -p hi; unset DISABLE_AUTOUPDATER');
    } finally { spy.mockRestore(); }
    expect(lines).toHaveLength(2);
    for (const k of ['DISABLE_AUTOUPDATER', 'DISABLE_INSTALLATION_CHECKS', 'CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL', 'DISABLE_ERROR_REPORTING', 'DISABLE_TELEMETRY']) {
      expect(lines[0]).toContain(`${k}=1 `);
    }
    // (the broader switches are left alone: the version check, `claude update` and sign-in need them)
    for (const k of ['DISABLE_GROWTHBOOK', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC']) expect(lines[0]).not.toContain(k);
    expect(lines[1]).not.toContain('DISABLE_AUTOUPDATER=1');
    expect(lines[1]).toContain('DISABLE_INSTALLATION_CHECKS=1 ');
  });
});

describe('quietEnv: what native and --vm start with', () => {
  it('telemetry and error reporting off by default; whatever the user set stays; TABCOMPUTER_CLAUDE_TELEMETRY=1 turns telemetry back on', () => {
    const d = quietEnv({});
    expect(d).toMatchObject({ DISABLE_ERROR_REPORTING: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' });
    expect(d).not.toHaveProperty('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC');
    expect(quietEnv({ TABCOMPUTER_CLAUDE_TELEMETRY: '1' })).not.toHaveProperty('DISABLE_TELEMETRY');
    expect(quietEnv({ DO_NOT_TRACK: '0' })).not.toHaveProperty('DISABLE_TELEMETRY');
    expect(quietEnv({ DISABLE_TELEMETRY: '' })).not.toHaveProperty('DISABLE_TELEMETRY');
    expect(quietEnv({ DISABLE_ERROR_REPORTING: '' })).not.toHaveProperty('DISABLE_ERROR_REPORTING');
  });
});

describe('claude install --native', () => {
  // A .deb: ar archive with an uncompressed data.tar holding `files`
  function tarOf(files: Record<string, Uint8Array>): Uint8Array {
    const blocks: Uint8Array[] = [];
    for (const [name, data] of Object.entries(files)) {
      const h = new Uint8Array(512);
      const put = (s: string, off: number) => h.set(new TextEncoder().encode(s), off);
      put(name, 0); put('0000755\0', 100); put('0000000\0', 108); put('0000000\0', 116);
      put(data.length.toString(8).padStart(11, '0') + '\0', 124); put('00000000000\0', 136);
      put('        ', 148); put('0', 156); put('ustar\0', 257); put('00', 263);
      put(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148);
      blocks.push(h, data, new Uint8Array((512 - (data.length % 512)) % 512));
    }
    blocks.push(new Uint8Array(1024));
    const out = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
    let o = 0; for (const b of blocks) { out.set(b, o); o += b.length; }
    return out;
  }
  function debOf(tar: Uint8Array): Uint8Array {
    const enc = new TextEncoder();
    const member = (name: string, data: Uint8Array) => {
      const h = enc.encode(`${name.padEnd(16)}${'0'.padEnd(12)}${'0'.padEnd(6)}${'0'.padEnd(6)}${'100644'.padEnd(8)}${String(data.length).padEnd(10)}\`\n`);
      return [h, data, data.length & 1 ? enc.encode('\n') : new Uint8Array(0)];
    };
    const parts = [enc.encode('!<arch>\n'), ...member('debian-binary', enc.encode('2.0\n')), ...member('data.tar', tar)];
    const out = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
    let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
    return out;
  }
  const hex = async (b: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource)), (x) => x.toString(16).padStart(2, '0')).join('');

  /**
   * This site's /claude-releases/ and /debian/pool/ (server.mjs) as the page's fetch sees them:
   * `files` by path; `mode` 'missing' 404s everything, 'html' is an older server's app shell, 'down' throws
   */
  function siteSource(files: Record<string, Uint8Array | string>, mode: 'ok' | 'missing' | 'html' | 'down' = 'ok') {
    const asked: string[] = [];
    return {
      asked,
      source: {
        origin: 'https://tab.test',
        fetch: async (url: string) => {
          const path = url.replace('https://tab.test', '');
          asked.push(path);
          if (mode === 'down') throw new TypeError('Failed to fetch');
          if (mode === 'html') return new Response('<!doctype html><title>tabcomputer</title>', { headers: { 'content-type': 'text/html' } });
          const body = mode === 'ok' ? files[path] : undefined;
          if (body === undefined) return new Response('not a served Claude Code release path\n', { status: 404 });
          const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
          return new Response(bytes as BodyInit, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) } });
        },
      },
    };
  }

  async function setup(binary: Uint8Array, manifestSum: string, site?: ReturnType<typeof siteSource>) {
    const { installNativeClaude } = await import('@shiro/commands/claude-native');
    const { fs } = await createTestShell();
    // The test FileSystem is shared between tests (one IndexedDB)
    for (const p of ['/home/user/.local/bin/claude', '/lib/ld-musl-x86_64.so.1']) await fs.unlink(p).catch(() => {});
    await fs.mkdir('/usr/lib/pkg/curl/bin', { recursive: true });
    await fs.writeFile('/usr/lib/pkg/curl/bin/curl', new Uint8Array([0x7f, 0x45, 0x4c, 0x46]), { mode: 0o755 });
    const libc = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3]);
    const deb = debOf(tarOf({ './usr/lib/x86_64-linux-musl/libc.so': libc }));
    const urls: Record<string, Uint8Array | string> = {
      'https://downloads.claude.ai/claude-code-releases/latest': '9.9.9\n',
      'https://downloads.claude.ai/claude-code-releases/9.9.9/manifest.json': JSON.stringify({ platforms: { 'linux-x64-musl': { checksum: manifestSum, size: binary.length } } }),
      'https://downloads.claude.ai/claude-code-releases/9.9.9/linux-x64-musl/claude': binary,
      'https://mirror.test/musl.deb': deb,
    };
    const lines: string[] = [];
    const shell = {
      async execute(line: string, out: (s: string) => void) {
        lines.push(line);
        const url = /(https:\/\/[^\s']+)'?\s*$/.exec(line)?.[1];
        const body = url ? urls[url] : undefined;
        if (body === undefined) return 22;
        const o = /-o '?([^\s']+)'?/.exec(line)?.[1];
        if (o) await fs.writeFile(o, body);
        else out(typeof body === 'string' ? body : '');
        return 0;
      },
    };
    const ctx: any = { fs, shell, env: { HOME: '/home/user', HTTPS_PROXY: 'http://proxy.test:3128' }, cwd: '/', stdout: '', stderr: '', args: [] };
    const muslDeb = { urls: ['https://deb.debian.org/debian/pool/main/m/musl/musl_test_amd64.deb', 'https://mirror.test/musl.deb'], sha256: await hex(deb), libc: 'usr/lib/x86_64-linux-musl/libc.so' };
    // (no site: the relay path alone, as on shiro and older servers)
    const run = () => installNativeClaude(ctx, '/home/user/.local/bin/claude', undefined, muslDeb, site?.source ?? null);
    return { fs, ctx, lines, run, libc, deb };
  }

  /** The files server.mjs serves for release 9.9.9 */
  const siteFiles = async (binary: Uint8Array, deb: Uint8Array, sum?: string) => ({
    '/claude-releases/latest': '9.9.9\n',
    '/claude-releases/9.9.9/manifest.json': JSON.stringify({ platforms: { 'linux-x64-musl': { checksum: sum ?? await hex(binary), size: binary.length } } }),
    '/claude-releases/9.9.9/linux-x64-musl/claude': binary,
    '/debian/pool/main/m/musl/musl_test_amd64.deb': deb,
  });

  it('downloads from this site with the page\'s fetch, no relay and no curl package (#40)', async () => {
    const binary = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 4, 2]);
    const probe = await setup(binary, await hex(binary));
    const site = siteSource(await siteFiles(binary, probe.deb));
    const { fs, ctx, lines, run, libc } = await setup(binary, await hex(binary), site);
    await fs.unlink('/usr/lib/pkg/curl/bin/curl').catch(() => {});
    expect(await run()).toBe(0);
    expect(Array.from(await fs.readFile('/home/user/.local/bin/claude') as Uint8Array)).toEqual(Array.from(binary));
    expect(Array.from(await fs.readFile('/lib/ld-musl-x86_64.so.1') as Uint8Array)).toEqual(Array.from(libc));
    expect(site.asked).toEqual(['/claude-releases/latest', '/claude-releases/9.9.9/manifest.json', '/claude-releases/9.9.9/linux-x64-musl/claude', '/debian/pool/main/m/musl/musl_test_amd64.deb']);
    expect(lines).toEqual([]); // nothing ran in the guest: no curl, no pkg install
    expect(ctx.stdout).toContain('https://tab.test/claude-releases/9.9.9/linux-x64-musl/claude');
    expect(ctx.stdout).toContain('Installed Claude Code 9.9.9');
  });

  for (const mode of ['missing', 'html', 'down'] as const) {
    it(`falls back to the relay when this site ${mode === 'missing' ? '404s' : mode === 'html' ? 'answers with its app shell (an older server)' : 'is unreachable'}`, async () => {
      const binary = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 7, 7]);
      const site = siteSource({}, mode);
      const { fs, ctx, lines, run } = await setup(binary, await hex(binary), site);
      expect(await run()).toBe(0);
      expect(Array.from(await fs.readFile('/home/user/.local/bin/claude') as Uint8Array)).toEqual(Array.from(binary));
      expect(site.asked[0]).toBe('/claude-releases/latest');
      expect(lines.some((l) => l.includes('downloads.claude.ai/claude-code-releases/9.9.9/linux-x64-musl/claude'))).toBe(true);
      expect(ctx.stdout).toContain('Installed Claude Code 9.9.9');
    });
  }

  it('falls back to the relay when this site\'s binary fails the sha256 check', async () => {
    const binary = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 5, 5]);
    const probe = await setup(binary, await hex(binary));
    // The site's copy is corrupt (same size, other bytes); the manifest is right
    const site = siteSource({ ...(await siteFiles(binary, probe.deb)), '/claude-releases/9.9.9/linux-x64-musl/claude': new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 6, 6]) });
    const { fs, ctx, lines, run } = await setup(binary, await hex(binary), site);
    expect(await run()).toBe(0);
    expect(ctx.stdout).toContain('sha256 mismatch');
    expect(lines.some((l) => l.includes('downloads.claude.ai/claude-code-releases/9.9.9/linux-x64-musl/claude'))).toBe(true);
    expect(Array.from(await fs.readFile('/home/user/.local/bin/claude') as Uint8Array)).toEqual(Array.from(binary));
  });

  it('downloads the latest musl build, checks its sha256 and installs musl\'s loader', async () => {
    const binary = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 9, 9, 9]);
    const { fs, ctx, lines, run, libc } = await setup(binary, await hex(binary));
    expect(await run()).toBe(0);
    expect(Array.from(await fs.readFile('/home/user/.local/bin/claude') as Uint8Array)).toEqual(Array.from(binary));
    expect(Array.from(await fs.readFile('/lib/ld-musl-x86_64.so.1') as Uint8Array)).toEqual(Array.from(libc));
    expect(ctx.stdout).toContain('Installed Claude Code 9.9.9');
    expect(lines.every((l) => !l.includes('/usr/lib/pkg/curl/bin/curl') || l.startsWith("HTTPS_PROXY='http://proxy.test:3128' "))).toBe(true);
  });

  it('refuses a binary whose sha256 differs from the manifest', async () => {
    const { fs, ctx, run } = await setup(new Uint8Array([1, 2, 3]), 'f'.repeat(64));
    expect(await run()).toBe(1);
    expect(ctx.stderr).toContain('sha256 mismatch');
    expect(await fs.exists('/home/user/.local/bin/claude')).toBe(false);
  });

  it('fails with a pointer to the relay when the guest has no network', async () => {
    const { ctx } = await setup(new Uint8Array([1]), 'f'.repeat(64));
    const { installNativeClaude } = await import('@shiro/commands/claude-native');
    ctx.shell = { execute: async () => 7 };
    expect(await installNativeClaude(ctx, '/home/user/.local/bin/claude', undefined, undefined, null)).toBe(1);
    expect(ctx.stderr).toContain('TCP relay');
  });
});

describe("a process's globalThis", () => {
  it('takes a new non-configurable global (undici defines its global dispatcher so; Gemini CLI threw)', async () => {
    const { shell } = await createTestShell();
    const r = await run(shell, `node -e "const s = Symbol.for('undici.globalDispatcher.1'); Object.defineProperty(globalThis, s, { value: 7, writable: true, enumerable: false, configurable: false }); console.log(globalThis[s], Object.getOwnPropertyDescriptor(globalThis, s).configurable)"`);
    expect(r.output).toContain('7 false');
  });
});

describe('the terminal after a script exits from a timer', () => {
  it('keeps drawing (gemini -p and the codex launcher froze it)', async () => {
    const ST = globalThis.setTimeout;
    const sleep = (ms: number) => new Promise((r) => ST(r, ms));
    const { terminal, type } = await createTestOS();
    const screen = () => {
      const b = (terminal.term as any).buffer.active, rows: string[] = [];
      for (let y = 0; y < b.length; y++) rows.push(b.getLine(y)?.translateToString(true) ?? '');
      return rows.join('\n');
    };
    await sleep(300);
    // xterm's write was scheduled through the script's setTimeout, which exit cancelled
    type(`node -e "setTimeout(()=>{console.log('late');process.exit(7)},100)"; echo "rc=$?"\r`);
    for (let i = 0; i < 50 && !/rc=\d/.test(screen()); i++) await sleep(100);
    expect(screen()).toMatch(/late\s*\n\s*rc=7/);
  }, 20000);
});
