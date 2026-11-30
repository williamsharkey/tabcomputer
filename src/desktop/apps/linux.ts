/**
 * Linux (tabkernel, docs/TABKERNEL.md): a terminal on the real Linux kernel
 * that runs beside tabcomputer's own (src/tabkernel/vm.ts). Each window is a
 * login shell on a pty of its own in the guest (Debian, arm64); the first
 * window boots the machine. Closing a window hangs its shell up; the machine
 * keeps running for the next one. The home folder is tabcomputer's own, and
 * `claude` there runs Claude Code on the page in this window
 * (src/tabkernel/bridge.ts).
 */
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import type { Pty } from 'unkernel/web';
import type { AppContext } from '../index';
import type { DesktopWindow } from '../wm';
import { terminalTheme, TERMINAL_FONT } from '../terminal-app';
import { ShiroTerminal } from '../../terminal';
import { bootLinux, linuxMachine } from '../../tabkernel/vm';
import { registerLinuxView, unregisterLinuxView, type LinuxView } from '../../tabkernel/views';

const DIM = (s: string) => `\x1b[2m${s}\x1b[0m`;

export const LINUX_GLYPH = 'M12 3.5c-2.2 0-3.5 1.9-3.5 4.4 0 1.3.3 2.2-.6 3.6-1.1 1.6-2.9 3.9-2.9 6.2 0 1.1.6 1.8 1.6 1.8h10.8c1 0 1.6-.7 1.6-1.8 0-2.3-1.8-4.6-2.9-6.2-.9-1.4-.6-2.3-.6-3.6 0-2.5-1.3-4.4-3.5-4.4zM10.5 8h.01M13.5 8h.01M10.5 10.5c.8.6 2.2.6 3 0';

export function open(ctx: AppContext, args?: Record<string, unknown>): DesktopWindow {
  const { wm } = ctx;
  const wa = wm.workArea();
  const width = Math.min(820, Math.max(320, wa.width - 80));
  const height = Math.min(500, Math.max(200, wa.height - 120));
  const root = document.createElement('div');
  root.className = 'sd-linux';
  root.style.cssText = `position:absolute;inset:0;padding:6px 0 0 8px;box-sizing:border-box;background:${terminalTheme(wm.theme()).background}`;
  const win = wm.createWindow({ appId: 'linux', title: 'Linux', width, height, content: { kind: 'dom', element: root } });

  const term = new Terminal({
    fontFamily: TERMINAL_FONT, fontSize: 13, cursorBlink: true, allowProposedApi: true, scrollback: 5000,
    theme: terminalTheme(wm.theme()), convertEol: false,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  term.open(root);
  const refit = () => { try { fit.fit(); } catch { /* not laid out yet */ } };
  requestAnimationFrame(refit);
  const offTheme = wm.on('theme-changed', () => { term.options.theme = terminalTheme(wm.theme()); root.style.background = terminalTheme(wm.theme()).background; });

  let pty: Pty | null = null;
  let closed = false;
  /** While a host program (claude) owns this window, keys go to it, not the guest's shell */
  let keysTo: ((data: string) => void) | null = null;
  const view: LinuxView = {
    win, term,
    lastInput: Date.now(),
    takeKeys(fn) { keysTo = fn; return () => { if (keysTo === fn) keysTo = null; term.focus(); }; },
    // `claude` typed here (src/tabkernel/bridge.ts): tabcomputer's terminal over this one while it runs
    async runTab(line, cwd, env) {
      if (!ctx.makeShell) return 127;
      const pane = document.createElement('div');
      pane.className = 'sd-term-pane sd-linux-tab';
      pane.style.cssText = `position:absolute;top:6px;left:8px;right:0;bottom:0;z-index:2;background:${terminalTheme(wm.theme()).background}`;
      root.appendChild(pane);
      // Linux's screen stays as it was under it, unseen
      if (term.element) term.element.style.visibility = 'hidden';
      const shell = ctx.makeShell();
      shell.cwd = cwd;
      Object.assign(shell.env, env);
      const t = new ShiroTerminal(pane, shell);
      shell.setTerminal(t);
      const offFocus = win.on('focus', () => t.term.focus());
      t.term.focus();
      try {
        return await t.runForeground(line);
      } finally {
        offFocus?.();
        try { t.dispose(); } catch { /* gone */ }
        pane.remove();
        if (term.element) term.element.style.visibility = '';
        refit();
        term.focus();
      }
    },
  };
  registerLinuxView(view);

  term.onData((d) => {
    view.lastInput = Date.now();
    if (keysTo) return keysTo(d);
    if (pty) { pty.write(d).catch(() => {}); return; }
    if (d === '\r' && !closed && startable) start();
  });
  let startable = false;
  const ro = new ResizeObserver(() => {
    refit();
    if (pty && (pty.cols !== term.cols || pty.rows !== term.rows)) pty.resize(term.cols, term.rows);
  });
  ro.observe(root);
  win.on('focus', () => term.focus());
  win.on('close', () => {
    closed = true;
    ro.disconnect();
    offTheme?.();
    unregisterLinuxView(view);
    pty?.close().catch(() => {});
    term.dispose();
  });

  async function start(): Promise<void> {
    startable = false;
    const booted = linuxMachine();
    if (!booted) term.write(DIM('Starting Linux (Debian 13 on arm64, in this tab)…') + '\r\n');
    try {
      const m = await bootLinux({ fs: ctx.fs, onProgress: (line) => { if (!closed) term.write(DIM(`  ${line}`) + '\r\n'); } });
      if (closed) return;
      if (!booted) {
        term.write(DIM(`Linux is up in ${(m.bootMs / 1000).toFixed(1)} s on ${m.cpus} CPU${m.cpus === 1 ? '' : 's'}, ${m.memoryMiB} MiB.`) + '\r\n');
        term.write(DIM('unkernel (github.com/pithings/unkernel): its licenses and source are at /licenses/unkernel/.') + '\r\n');
        for (const n of m.notes) term.write(`\x1b[33m${n}\x1b[0m\r\n`);
      }
      refit();
      const cwd = typeof args?.cwd === 'string' ? args.cwd : undefined;
      const p = await m.vm.spawn(undefined, [], { cols: term.cols, rows: term.rows, ...(cwd ? { cwd } : {}) });
      if (closed) { p.close().catch(() => {}); return; }
      pty = p;
      const reader = p.output.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        term.write(value);
      }
      await p.ended.catch(() => {});
      pty = null;
      if (closed) return;
      term.write('\r\n' + DIM(`[the shell ended${p.exitCode !== null ? ` with status ${p.exitCode}` : ''}; press Enter for a new one]`) + '\r\n');
      startable = true;
    } catch (e) {
      pty = null;
      if (closed) return;
      term.write(`\r\n\x1b[31m${(e as Error)?.message ?? e}\x1b[0m\r\n` + DIM('[press Enter to try again]') + '\r\n');
      startable = true;
    }
  }
  start();
  setTimeout(() => term.focus(), 0);
  return win;
}
