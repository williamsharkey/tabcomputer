// tabkernel (docs/TABKERNEL.md): a real Linux kernel beside tabcomputer's own, in Chromium.
// Needs a build and a server with the relay on for the page's origin, and unkernel's
// Debian image from GitHub (server.mjs /unkernel/, fetched once):
//   npm run build && PORT=5311 STATIC_DIR=$PWD/dist TABCOMPUTER_TCP_RELAY=1 \
//     TABCOMPUTER_TCP_ORIGINS=http://localhost:5311 node server.mjs &
//   node tests/browser/tabkernel.mjs [http://localhost:5311/] [--shots DIR]
//
//   profile     ?profile=tabkernel has the Linux app; `linux` elsewhere says where it is
//   command     `linux CMD`: Debian on aarch64, the CPUs, the exit status, stdin
//   network     the guest reaches https://example.com through /wisp (the relay's policy),
//               and a port the relay refuses stays closed
//   window      the Linux app: a login shell at its prompt, typing reaches it, resize
//   disk        a file written in Linux is there after a reload
// It prints the times. Exits 1 if any check fails.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromiumPath, loadPlaywright } from './_browser.mjs';
const { chromium } = loadPlaywright();
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const shots = opt('--shots');
const base = args[0] || 'http://localhost:5311/';
if (shots) mkdirSync(shots, { recursive: true });

let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `: ${detail}` : ''}`); if (!ok) failures++; };
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
const secs = (ms) => `${(ms / 1000).toFixed(2)} s`;

const browser = await chromium.launch({ executablePath: chromiumPath('/opt/pw-browsers/chromium'), args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

async function load(url) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (/tabkernel|unkernel/i.test(m.text())) console.log('[console]', m.text()); });
  const t0 = Date.now();
  await page.goto(new URL(url, base).toString());
  await page.waitForFunction(() => window.__tabcomputer?.terminal && !document.querySelector('.sd-booting'), null, { timeout: 90_000 });
  return { page, loadMs: Date.now() - t0 };
}
const sh = (page, cmd) => page.evaluate(async (cmd) => {
  let out = '';
  const s = Object.assign(window.__tabcomputer.shell.fork(), { terminal: null });
  s.cwd = '/home/user';
  const t = performance.now();
  const code = await s.execute(cmd, (x) => { out += x; }, (x) => { out += x; });
  return { out: out.replace(/\r\n/g, '\n').replace(/\x1b\[[0-9;]*m/g, '').trim(), code, ms: performance.now() - t };
}, cmd);
/** The Linux window's screen, from xterm's DOM rows */
const screen = (page) => page.evaluate(() => [...document.querySelectorAll('.sd-linux .xterm-rows > div')].map((r) => r.textContent.replace(/ /g, ' ').trimEnd()).join('\n'));

try {
  // profile: the default profile has no Linux app, and `linux` says where it is
  {
    const { page } = await load('/?profile=');
    const apps = await page.evaluate(() => window.__tabcomputer.desktop.apps().map((a) => a.id));
    check(!apps.includes('linux'), 'the default profile has no Linux app');
    const r = await sh(page, 'linux uname');
    check(r.code === 1 && /profile=tabkernel/.test(r.out), '`linux` on the default profile names the tabkernel profile', r.out);
    await page.close();
  }

  const { page, loadMs } = await load('/?profile=tabkernel');
  console.log(`page loaded in ${secs(loadMs)}`);
  const apps = await page.evaluate(() => window.__tabcomputer.desktop.apps().map((a) => a.id));
  check(apps.includes('linux'), '?profile=tabkernel has the Linux app');

  // command
  let r = await sh(page, `linux 'uname -sm; nproc; cat /etc/debian_version; id -un'`);
  console.log(`first linux command (boots Linux): ${secs(r.ms)}`);
  const lines = r.out.split('\n').filter((l) => !/…$/.test(l));
  check(r.code === 0 && lines[0] === 'Linux aarch64', 'Linux on aarch64', r.out);
  check(Number(lines[1]) >= 1, `${lines[1]} CPU(s)`, r.out);
  check(/^\d+(\.\d+)?/.test(lines[2] || ''), `Debian ${lines[2]}`, r.out);
  check(lines[3] === 'user', 'runs as user', r.out);
  r = await sh(page, 'linux "exit 7"');
  check(r.code === 7, 'the exit status comes back', `${r.code}`);
  r = await sh(page, `linux 'echo hi-$((6*7))'`);
  console.log(`a linux command once it runs: ${secs(r.ms)}`);
  check(r.out === 'hi-42', 'a second command', r.out);
  r = await sh(page, 'echo from-tab | linux tr a-z A-Z');
  check(r.out === 'FROM-TAB', 'stdin reaches the guest', r.out);

  // network
  r = await sh(page, `linux 'curl -sS -o /dev/null -w "%{http_code}" https://example.com/'`);
  check(r.out.endsWith('200'), `https://example.com from Linux through /wisp (${secs(r.ms)})`, r.out);
  r = await sh(page, `linux 'curl -sS -m 10 -o /dev/null -w "%{http_code}" http://example.com:8080/ ; echo " exit=$?"'`);
  check(!/^200/.test(r.out) && /exit=[1-9]/.test(r.out), 'a port the relay refuses stays closed', r.out);

  // window
  const t0 = Date.now();
  await page.evaluate(() => window.__tabcomputer.desktop.openApp('linux'));
  await page.waitForFunction(() => /([$#]|⇒)\s*$/m.test([...document.querySelectorAll('.sd-linux .xterm-rows > div')].map((r) => r.textContent.replace(/ /g, ' ').trimEnd()).join('\n')), null, { timeout: 60_000 }).catch(() => {});
  console.log(`Linux window to its prompt (machine running): ${secs(Date.now() - t0)}`);
  let s = await screen(page);
  check(/([$#]|⇒)\s*$/m.test(s), 'the window shows a shell prompt', s.slice(-300));
  await page.keyboard.type('echo typed-$((40+2))\n', { delay: 15 });
  await page.waitForFunction(() => /typed-42/.test([...document.querySelectorAll('.sd-linux .xterm-rows > div')].map((r) => r.textContent).join('\n').replace(/typed-\$\(\(40\+2\)\)/, '')), null, { timeout: 20_000 }).catch(() => {});
  s = await screen(page);
  check(/^typed-42$/m.test(s), 'typing in the window reaches the shell', s.slice(-300));
  await page.keyboard.type('tput cols\n', { delay: 15 });
  await page.waitForTimeout(800);
  s = await screen(page);
  const cols = Number((s.match(/^(\d+)$/m) || [])[1]);
  check(cols > 60, `the shell knows the window's width (${cols} columns)`, s.slice(-200));
  await shot(page, 'linux-window');

  // disk
  const stamp = `kept-${Date.now()}`;
  r = await sh(page, `linux 'echo ${stamp} > ~/tabkernel-check.txt && sync'`);
  check(r.code === 0, 'a file written in Linux');
  await page.reload();
  await page.waitForFunction(() => window.__tabcomputer?.terminal && !document.querySelector('.sd-booting'), null, { timeout: 90_000 });
  r = await sh(page, `linux 'cat ~/tabkernel-check.txt'`);
  console.log(`first linux command after a reload: ${secs(r.ms)}`);
  check(r.out.split('\n').pop() === stamp, 'the file is there after a reload', r.out);
  await sh(page, `linux 'rm -f ~/tabkernel-check.txt'`);
} catch (e) {
  check(false, 'the run', e?.stack || String(e));
} finally {
  await browser.close();
}
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
