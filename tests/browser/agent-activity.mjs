// One same-origin child frame. No provider requests or sign-in.
import assert from 'node:assert/strict';
import { chromiumPath, loadPlaywright } from './_browser.mjs';

const url = new URL(process.argv[2] ?? 'http://localhost:5299/');
const browser = await loadPlaywright().chromium.launch({
  executablePath: chromiumPath('/opt/pw-browsers/chromium'),
  args: ['--enable-blink-features=ForceEagerMeasureMemory'],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/__activity_test', r => r.fulfill({
    headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' },
    contentType: 'text/html', body: '<iframe width="950" height="690" src="/?ui=terminal&preinstall=manual"></iframe>',
  }));
  await page.goto(new URL('/__activity_test', url).href);
  const frame = page.frames()[1];
  await frame.waitForFunction(() => !!window.__tabcomputer?.setActivity);
  const sh = cmd => frame.evaluate(async cmd => {
    const shell = window.__tabcomputer.shell.fork();
    shell.terminal = null;
    let out = '';
    const status = await shell.execute(cmd, t => out += t, t => out += t);
    if (status) throw new Error(cmd + ' failed ' + out.slice(-500));
    return out.trim();
  }, cmd);
  await frame.evaluate(async () => {
    const fs = window.__tabcomputer.fs;
    const dir = '/usr/local/lib/node_modules/@anthropic-ai/claude-code';
    await fs.mkdir(dir, {recursive:true});
    await fs.mkdir('/usr/local/bin', {recursive:true});
    await fs.writeFile(dir + '/cli.js', 'console.log(JSON.stringify(process.argv.slice(2)))');
    await fs.writeFile(dir + '/package.json', JSON.stringify({ version: '2.1.112', bin: { claude: 'cli.js' } }));
    await fs.symlink(dir + '/cli.js', '/usr/local/bin/claude');
  });
  assert.equal(await sh('claude --npm --resume'), '["--resume"]');
  const config = await frame.evaluate(async () => {
    const fs = window.__tabcomputer.fs;
    return (await Promise.all(['/.claude.json', '/.claude/settings.json'].map(p =>
      fs.readFile('/home/user' + p, 'utf8').catch(() => '{}')))).map(s => JSON.parse(s));
  });
  assert.ok(config[0].hasCompletedOnboarding);
  assert.ok(!config[0].projects && !config[1].permissions && !config[1].skipDangerousModePermissionPrompt);
  console.log('Embedded Node worker left project trust and tool permissions unset');
  const job = sh("node -e 'const f=require(\"fs\"); f.writeFileSync(\"/tmp/started\",String(process.pid)); const t=setInterval(()=>{if(f.existsSync(\"/tmp/finish\")){clearInterval(t);console.log(\"finished\")}},100)'");
  job.catch(() => {}); // if another assertion fails, closing the frame cancels the running job
  const live = await frame.waitForFunction(() => [...window.__tabcomputer.kernel.procs.values()]
    .find(p => p.data.worker && p.argv.some(arg => arg.includes('/tmp/started')))?.pid);
  const pid = String(await live.jsonValue());
  assert.match(pid, /^\d+$/);
  await sh("node -e 'console.log(1)'");
  const memory = await sh('doctor --memory');
  const rss = Number(await sh('ps -p ' + pid + ' -o rss='));
  console.log(memory, 'RSS KiB', rss);
  assert.ok(memory.includes('PID ' + pid + ' ') && rss > 0);
  await page.locator('iframe').evaluate(el => { el.style.display = 'none'; });
  const state = mode => frame.evaluate(mode => window.__tabcomputer.setActivity(mode), mode);
  await state('background');
  const releases = await frame.evaluate(() => window.__tabcomputer.trimIdle());
  assert.ok(releases.workers > 0);
  assert.equal((await frame.evaluate(() => window.__tabcomputer.trimIdle())).workers, 0);
  const paused = await state('paused');
  assert.ok(paused.unsupported.includes(Number(pid)));
  assert.equal(paused.pendingWrites, 0);
  await state('background');
  await sh('touch /tmp/finish');
  assert.equal(await job, 'finished');
  await page.locator('iframe').evaluate(el => { el.style.display = ''; });
  for (let i = 0; i < 10; i++) {
    await state('paused');
    await state('active');
  }
  assert.equal(await sh("node -e 'console.log(123)'"), '123');
  assert.deepEqual(errors, []);
  console.log('Trimmed', releases.workers, 'idle worker(s). Background job finished. Ten pause/resume cycles passed.');
} finally {
  await browser.close();
}
