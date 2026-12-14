import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { installOsc52 } from './utils/osc52';
import { installTermQueries } from './utils/term-queries';
import { useUnicode11 } from './utils/term-unicode';
import { Shell } from './shell';
import buildNumber from '../build-number.txt?raw';
import { bufferToString } from './utils/copy-utils';
import { setActiveTerminal } from './active-terminal';
import { createHudPanel, HudPanel } from './hud-panel';
import { spawnInWindow } from './commands/spawn';
import { TtySession } from './kernel/pty';
import { needsMoreInput } from './shell-syntax';
import { activeProfile } from './profile';
import { pinTerminalTimers } from './node-compat/page-globals';
import { safeMode, safeModeBanner, bootStep } from './safe-mode';
import { onWorkspaceActivity, workspaceActive } from './workspace-activity';
import * as agentResume from './agent-resume';
import { sessionEnd, sessionStart } from './session-log';
import { frozenLastTimeNotice } from './watchdog';
import { installFilePaste, pasteImagePaths } from './terminal-file-paste';
import { readClipboardImage } from './utils/clipboard';
import { isCommandLink, offerCommand, offeredCommand } from './terminal-links';

/**
 * Last index of a CSI (`ESC [`) or SS3 (`ESC O`) sequence starting at `i`, or
 * -1. A mouse report is `ESC [ < btn ; col ; row M` (release ends in `m`).
 * The line editor used to skip only `ESC [ <` and type the rest, so moving
 * the pointer over a terminal Claude had left in mouse mode filled the
 * prompt with `35;11;37M`.
 */
export function csiEnd(data: string, i: number): number {
  if (data[i] !== '\x1b') return -1;
  const kind = data[i + 1];
  if (kind !== '[' && kind !== 'O') return -1;
  if (kind === 'O') return i + 2 < data.length ? i + 2 : i + 1;
  for (let j = i + 2; j < data.length; j++) {
    const c = data.charCodeAt(j);
    if (c >= 0x40 && c <= 0x7e) return j;
    if (c < 0x20 || c > 0x3f) return j - 1;
  }
  return Math.max(i + 1, data.length - 1);
}

/** The first number of a CSI sequence (`ESC [ < 35 ; …` → 35). */
function csiFirstParam(seq: string): number {
  const body = seq.replace(/^\x1b\[/, '').replace(/^[?<>=]/, '');
  const n = /^[0-9]*/.exec(body)?.[0];
  return n ? Number(n) : 0;
}

/** The commands the banner's links type (drawHud). Offered from the start: a restored screen still shows an earlier load's banner */
export const BANNER_COMMANDS = ['claude', 'gh auth login', 'remote start', 'help', 'finder'];
for (const cmd of BANNER_COMMANDS) offerCommand(cmd);

/**
 * HUD (Heads-Up Display) state for dynamic banner updates.
 * Tracks where the banner was drawn and allows in-place updates.
 */
interface HudState {
  startRow: number;      // Absolute row in buffer where HUD starts
  lineCount: number;     // Number of lines in the HUD
  // Positions of updatable elements (row offset from startRow, column)
  slots: {
    remoteCode: { row: number; col: number; width: number };
    recStatus: { row: number; col: number; width: number };
  };
}

export class ShiroTerminal {
  /** Live terminals, so status can go to an idle one (e.g. the upper pane of a split). */
  static instances = new Set<ShiroTerminal>();
  /** xterm options applied to every new terminal over the defaults (the desktop's theme and font) */
  static optionOverrides: Record<string, unknown> = {};
  /** Set on extra panes: typing `exit` (or Ctrl-D on an empty line) at the prompt closes the pane */
  onExit?: () => void;
  /** Replaces the startup HUD (the desktop draws a compact welcome instead) */
  banner?: (t: ShiroTerminal) => void;
  /** Sees files dropped on any terminal first; true when it took them (drop-handler.ts: a snapshot GIF) */
  static claimDrop?: (files: File[], t: ShiroTerminal) => Promise<boolean>;
  private teardown?: () => void;

  term: Terminal;
  fitAddon: FitAddon;
  /** Controlling tty: kernel jobs get the pty slave; keystrokes go to it while one is in the foreground */
  tty: TtySession;
  private shell: Shell;
  private lineBuffer = '';
  private cursorPos = 0;
  private historyIndex = -1;
  private savedLine = '';
  private running = false;
  /** restoreScreen has drawn this terminal's prompt (start() then doesn't) */
  private promptRestored = false;
  private userInputCallback: ((input: string) => void) | null = null;
  private userInputBuffer = '';
  private userInputCursorPos = 0;
  private rawModeCallback: ((key: string) => void) | null = null;
  private stdinPassthrough: ((data: string) => void) | null = null;
  private stdinForceExitCallback: (() => void) | null = null;
  private lastCtrlCTime = 0;
  private pendingStdinInput: string[] = [];
  /** Lines of a command not yet whole (an open if, quote, here-doc), read with the "> " prompt */
  private continuation: string | null = null;
  /** Ctrl-C while a command ran: the type-ahead queued behind it is dropped, as a tty's VINTR flush */
  private typeAheadDropped = false;
  private iframeContainer: HTMLElement | null = null;
  private displayedRows = 1; // track how many terminal rows the current prompt+input spans
  private resizeCallbacks: ((cols: number, rows: number) => void)[] = [];

  // HUD state for dynamic updates
  private hud: HudState | null = null;
  private hudPanel: HudPanel | null = null;
  private stopHudCheck?: () => void;

  // Reverse history search state (Ctrl+R)
  private reverseSearchMode = false;
  private reverseSearchQuery = '';
  private reverseSearchIndex = -1;

  constructor(container: HTMLElement, shell: Shell) {
    ShiroTerminal.instances.add(this);
    this.shell = shell;
    this.term = new Terminal({
      allowProposedApi: true, // term.unicode (useUnicode11)
      theme: {
        background: '#1a1a2e',
        foreground: '#e0e0e0',
        cursor: '#00d4ff',
        cursorAccent: '#1a1a2e',
        selectionBackground: '#3d3d5c',
        black: '#1a1a2e',
        red: '#ff6b6b',
        green: '#51cf66',
        yellow: '#ffd43b',
        blue: '#74c0fc',
        magenta: '#cc5de8',
        cyan: '#66d9e8',
        white: '#e0e0e0',
        brightBlack: '#4a4a6a',
        brightRed: '#ff8787',
        brightGreen: '#69db7c',
        brightYellow: '#ffe066',
        brightBlue: '#91d5ff',
        brightMagenta: '#e599f7',
        brightCyan: '#99e9f2',
        brightWhite: '#ffffff',
      },
      fontFamily: '"JetBrains Mono", "Fira Code", "Cascadia Code", monospace',
      fontSize: 14,
      lineHeight: 1.12,
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 10000,
      linkHandler: {
        allowNonHttpProtocols: true,
        activate: (_event: MouseEvent, uri: string) => {
          // Handle special shiro:// URLs for banner actions
          if (uri === 'shiro://rec') {
            // Toggle termcast recording
            const session = (window as any).__termcastSession;
            const cmd = session ? 'termcast stop' : 'termcast start';
            // Execute through shell and display output
            this.term.writeln('');
            this.shell.execute(
              cmd,
              (s) => this.term.write(s),
              (s) => this.term.write(`\x1b[31m${s}\x1b[0m`)
            ).then(() => {
              this.showPrompt();
            });
            return;
          }
          if (uri === 'shiro://remote') {
            void import('./commands/remote').then(m => m.openRemotePanel());
            return;
          }
          if (uri === 'shiro://about') {
            window.open('/about', '_blank');
            return;
          }
          if (uri === 'shiro://templates') {
            void import('./template-palette').then(({ showTemplatePalette }) => showTemplatePalette(
              (name, cmd, splitPort) => spawnInWindow(this.shell, cmd, name, splitPort),
              (templateId) => {
                import('./living-templates').then(({ livingTemplates }) => {
                  import('./template-runner').then(({ runLivingTemplate }) => {
                    const tmpl = livingTemplates.find(t => t.id === templateId);
                    if (tmpl) runLivingTemplate(this.shell, tmpl);
                  });
                });
              },
            ));
            return;
          }
          if (uri === 'shiro://claude') {
            this.term.writeln('');
            this.shell.execute(
              'claude-window',
              (s) => this.term.write(s),
              (s) => this.term.write(`\x1b[31m${s}\x1b[0m`)
            ).then(() => {
              this.showPrompt();
            });
            return;
          }
          // Handle shiro://cmd/<command> — run a shell command from HUD links.
          // Only a command tabcomputer itself offers (src/terminal-links.ts): a program can
          // print such a link too, and a click on that one runs nothing.
          if (isCommandLink(uri)) {
            const cmd = offeredCommand(uri);
            if (cmd === null) { console.warn('[terminal] a command link tabcomputer did not write was clicked; nothing ran'); return; }
            // Type it at an idle prompt, exactly as if the user had (interactive
            // commands like `claude` then get the terminal properly)
            if (!this.isBusy() && !this.lineBuffer) {
              this.injectInput(cmd + '\r');
              return;
            }
            this.term.writeln('');
            this.shell.execute(
              cmd,
              (s) => this.term.write(s),
              (s) => this.term.write(`\x1b[31m${s}\x1b[0m`)
            ).then(() => {
              this.showPrompt();
            });
            return;
          }
          // Handle shiro://copy?text=... — copy text to clipboard
          if (uri.startsWith('shiro://copy?text=')) {
            const text = decodeURIComponent(uri.slice('shiro://copy?text='.length));
            navigator.clipboard.writeText(text).then(() => {
              this.term.writeln('\r\n\x1b[32m  URL copied to clipboard\x1b[0m');
            }).catch(() => {
              // Fallback: select text in a prompt
              prompt('Copy this URL:', text);
            });
            return;
          }
          // Open regular links directly without confirmation popup
          window.open(uri, '_blank', 'noopener');
        },
      },
      ...ShiroTerminal.optionOverrides,
    });
    pinTerminalTimers(this.term);

    this.fitAddon = new FitAddon();
    this.term.loadAddon(this.fitAddon);
    installOsc52(this.term);
    installTermQueries(this.term);
    useUnicode11(this.term);
    this.term.open(container);
    this.fitAddon.fit();

    // Iframe container for virtual servers — one per page, shared by every pane
    const existingIframes = document.getElementById('shiro-iframes');
    if (existingIframes) {
      this.iframeContainer = existingIframes;
    } else {
      this.iframeContainer = document.createElement('div');
      this.iframeContainer.id = 'shiro-iframes';
      this.iframeContainer.style.cssText = `
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        z-index: 1000;
        background: #1a1a2e;
        border-top: 2px solid #3d3d5c;
        display: none;
      `;
      document.body.appendChild(this.iframeContainer);
    }

    const ttyDecoder = new TextDecoder();
    this.tty = new TtySession({
      winsize: { rows: this.term.rows, cols: this.term.cols },
      // Through writeOutput, so secret masking applies to kernel programs too
      onOutput: (bytes) => this.writeOutput(ttyDecoder.decode(bytes, { stream: true })),
    });
    // Keys typed while a command was starting belong to the job that takes the tty
    this.tty.onJobForeground = () => {
      if (this.stdinPassthrough || this.userInputCallback || !this.pendingStdinInput.length) return;
      const pending = this.pendingStdinInput;
      this.pendingStdinInput = [];
      for (const d of pending) this.tty.pty.input(d);
    };

    // Every size change reaches the pty (SIGWINCH to the foreground job), whatever
    // resized xterm: a refit, the desktop window, a font change
    this.term.onResize(({ cols, rows }) => {
      this.tty.resize(rows, cols);
      this.resizeCallbacks.forEach(cb => cb(cols, rows));
    });
    // (the size may have changed between the TtySession's creation and now)
    this.tty.resize(this.term.rows, this.term.cols);

    // Refit on window resize
    const refit = () => {
      this.fitAddon.fit();
    };
    window.addEventListener('resize', refit);

    // ResizeObserver catches container size changes that don't trigger window resize
    // (e.g., dev tools opening/closing, CSS layout changes, pane dividers)
    const resizeObserver = new ResizeObserver(refit);
    resizeObserver.observe(container);
    // An image pasted (Cmd+V) or dropped here is saved to /tmp and its path pasted (terminal-file-paste.ts)
    const offFilePaste = installFilePaste(container, () => ({
      fs: this.shell.fs,
      paste: (text) => this.term.paste(text),
      claimDrop: ShiroTerminal.claimDrop && ((files) => ShiroTerminal.claimDrop!(files, this)),
    }), () => this.term.element);
    this.teardown = () => {
      window.removeEventListener('resize', refit);
      resizeObserver.disconnect();
      offFilePaste();
      this.tty.dispose();
    };

    this.term.onData((data: string) => this.handleInput(data));
    // X10-encoded mouse reports (mode 1000 without 1006: htop, mc) come as
    // bytes, not text; a kernel job reads them raw from the pty
    this.term.onBinary((data: string) => {
      if (this.tty.jobInForeground) this.tty.pty.input(Uint8Array.from(data, (c) => c.charCodeAt(0) & 0xff));
      else void this.handleInput(data);
    });

    // Register as active terminal (default on startup)
    setActiveTerminal(this);
    this.term.textarea?.addEventListener('focus', () => {
      setActiveTerminal(this);
    });

    // Mobile copy/paste is now handled by the unified toolbar in mobile-input.ts
  }

  /**
   * Paste the browser clipboard (a menu's Paste): its text, or when it holds
   * only an image, the image saved to /tmp, as its path (as a Cmd+V paste).
   */
  async pasteClipboard(): Promise<void> {
    let text = '';
    try { text = (await navigator.clipboard?.readText()) ?? ''; } catch { /* refused */ }
    if (text) { this.term.paste(text); return; }
    const image = await readClipboardImage();
    if (image) await pasteImagePaths({ fs: this.shell.fs, paste: (s) => this.term.paste(s) }, [{ type: image.type, bytes: async () => image.bytes }], 'paste');
  }

  /** Remove this terminal for good (closing a pane). The shared iframe container stays. */
  dispose(): void {
    this.teardown?.();
    this.stopHudCheck?.();
    this.hudPanel?.destroy();
    this.hudPanel = null;
    ShiroTerminal.instances.delete(this);
    const term = this.term;
    // One task later: xterm's Viewport runs a setTimeout(syncScrollArea) queued
    // at open(), which throws on a disposed terminal (a pane closed right after
    // opening)
    setTimeout(() => {
      // xterm 5.5 never disposes CoreBrowserService's ScreenDprMonitor: its window
      // 'resize' and DPR media-query listeners outlived every closed pane
      try { (term as any)._core?._coreBrowserService?._screenDprMonitor?.dispose(); } catch { /* internals moved */ }
      try { term.dispose(); } catch { /* already gone */ }
    }, 0);
  }

  /** Start an extra pane's shell: prompt only, no banner and no ~/.profile (it may autostart things). */
  startPane(): void {
    this.showPrompt();
  }

  writeOutput(text: string): void {
    // Mask any secret env values (tokens, API keys) before rendering
    text = this.shell.maskSecrets(text);
    this.term.write(text);
  }

  /**
   * Something the page itself says here, not a command's output (a link that
   * was refused): on a line of its own, and at an idle prompt the prompt is
   * drawn again under it. A terminal that is idle then still ends at its
   * prompt, which is what session restore takes its last line for: a line
   * left under the prompt was dropped as if it were one, and the prompt above
   * it stayed, once more at every reload (tabcomputer#128).
   */
  notice(text: string): void {
    this.term.write(`\r\n${text.replace(/\r?\n/g, '\r\n')}\r\n`);
    if (!this.running) this.showPrompt();
  }

  /**
   * Get the iframe container for virtual servers.
   * Shows the container when called.
   */
  getIframeContainer(): HTMLElement | null {
    if (this.iframeContainer) {
      this.iframeContainer.style.display = 'block';
    }
    return this.iframeContainer;
  }

  /**
   * Hide the iframe container
   */
  hideIframeContainer(): void {
    if (this.iframeContainer) {
      this.iframeContainer.style.display = 'none';
      this.iframeContainer.innerHTML = '';
    }
  }

  /**
   * Get the terminal buffer content as a string.
   * Respects xterm.js isWrapped flag to avoid spurious newlines on soft-wrapped lines.
   * Used by clip-report to copy terminal history.
   */
  getBufferContent(): string {
    return bufferToString(this.term);
  }

  /**
   * Get the output of the last command by scanning backward for prompt patterns.
   * Extracts text between the two most recent prompts. Falls back to last 50
   * logical lines if fewer than 2 prompts are found.
   */
  getLastCommandOutput(): string {
    const content = bufferToString(this.term);
    const lines = content.split('\n');

    // Match prompt patterns: user@host:path$ or user@host:pathℝ
    const promptRe = /^.+@.+:.+[$ℝ] /;

    // Find the last two prompt lines (scanning backward)
    const promptIndices: number[] = [];
    for (let i = lines.length - 1; i >= 0 && promptIndices.length < 2; i--) {
      if (promptRe.test(lines[i])) {
        promptIndices.unshift(i);
      }
    }

    if (promptIndices.length >= 2) {
      // Extract between 2nd-to-last prompt and last prompt
      const start = promptIndices[0] + 1;
      const end = promptIndices[1];
      return lines.slice(start, end).join('\n');
    }

    // Fallback: last 50 logical lines
    return lines.slice(-50).join('\n');
  }

  /** Inject raw input as if typed. Used by virtual keys and voice input. */
  injectInput(data: string): void {
    this.handleInput(data);
  }

  /**
   * Enter raw mode - all keystrokes go directly to the callback.
   * Used by interactive commands like vi that need character-by-character input.
   */
  enterRawMode(callback: (key: string) => void): void {
    this.rawModeCallback = callback;
  }

  /**
   * Exit raw mode - return to normal line-editing mode.
   */
  exitRawMode(): void {
    this.rawModeCallback = null;
  }

  /**
   * Check if terminal is in raw mode.
   */
  isRawMode(): boolean {
    return this.rawModeCallback !== null;
  }

  /**
   * Enter stdin passthrough mode — raw xterm.js data is forwarded to the callback
   * without any key parsing. Used by Node.js scripts that need real stdin (e.g., ink).
   * Takes precedence over rawModeCallback.
   * @param forceExitCallback Optional callback for double Ctrl+C force kill
   */
  enterStdinPassthrough(callback: (data: string) => void, forceExitCallback?: () => void): void {
    this.stdinPassthrough = callback;
    this.stdinForceExitCallback = forceExitCallback || null;
    this.lastCtrlCTime = 0;
    // Flush any input that arrived while passthrough was null
    if (this.pendingStdinInput.length > 0) {
      const pending = this.pendingStdinInput;
      this.pendingStdinInput = [];
      for (const data of pending) {
        callback(data);
      }
    }
  }

  /**
   * Exit stdin passthrough mode.
   */
  exitStdinPassthrough(): void {
    this.stdinPassthrough = null;
    this.stdinForceExitCallback = null;
    this.lastCtrlCTime = 0;
    this.pendingStdinInput = [];
  }

  /**
   * Register a callback for terminal resize events (used by ink for layout).
   */
  onResize(callback: (cols: number, rows: number) => void): () => void {
    this.resizeCallbacks.push(callback);
    return () => { this.resizeCallbacks = this.resizeCallbacks.filter(cb => cb !== callback); };
  }

  /**
   * Get terminal dimensions (rows and cols).
   */
  getSize(): { rows: number; cols: number } {
    return { rows: this.term.rows, cols: this.term.cols };
  }

  /**
   * Called by ShiroProvider.readFromUser() to collect a line of input
   * from the user while a command (e.g. Spirit) is running.
   */
  waitForUserInput(): Promise<string> {
    return new Promise<string>((resolve) => {
      this.userInputBuffer = '';
      this.userInputCursorPos = 0;
      this.userInputCallback = resolve;
      // Lines pasted or typed ahead are read first, as from a tty
      if (this.pendingStdinInput.length) {
        const pending = this.pendingStdinInput.join('');
        this.pendingStdinInput = [];
        this.handleUserInput(pending);
      }
    });
  }

  async start() {
    this.drawBanner();
    const safe = safeMode();
    if (safe) {
      for (const line of safeModeBanner(safe, location.href)) this.term.writeln(line);
      this.term.writeln('');
    } else {
      // The last load froze and was closed: say what it ran, and offer safe mode
      // before ~/.profile (which may start the same thing again)
      for (const line of await frozenLastTimeNotice(location.href)) this.term.writeln(line);
      // Source ~/.profile if it exists (env vars, aliases, etc. — persisted in IndexedDB).
      // Boot goes on after 15 s: a ~/.profile that runs something long can't hold it up
      await bootStep('~/.profile', async () => {
        const profile = await this.shell.fs.readFile('/home/user/.profile').catch(() => null);
        if (profile === null) return;
        const text = typeof profile === 'string' ? profile : new TextDecoder().decode(profile);
        if (text.trim()) await this.shell.execute(text, () => {}, () => {});
      });
    }
    // ~/.profile may have started a command through injectInput (e.g. an autostart
    // that launches Claude); that command prints the prompt when it finishes, and a
    // prompt now would land on top of its screen. Session restore may have put the
    // old screen back meanwhile, with a prompt under it: a second would follow it on its line.
    if (!this.running && !this.promptRestored) this.showPrompt();
  }

  /**
   * Draw the HUD (heads-up display) banner and track its position for dynamic updates.
   * Can be called anytime to draw a fresh HUD at the current cursor position.
   */
  drawHud() {
    const W = 43; // box width in visible columns
    const build = buildNumber.trim().padStart(4, '0');

    // Detect subdomain
    const hostname = typeof window !== 'undefined' ? window.location.hostname : 'shiro.computer';
    const subdomainMatch = hostname.match(/^([^.]+)\.shiro\.computer$/);
    const displayHost = subdomainMatch ? `${subdomainMatch[1]}.shiro.computer` : (activeProfile().brand?.domain ?? 'shiro.computer');
    const hostDisplay = displayHost.length <= 20 ? displayHost : displayHost.slice(0, 17) + '...';

    // Record HUD start position (absolute row in buffer)
    const buffer = this.term.buffer.active;
    const startRow = buffer.baseY + buffer.cursorY;

    // Check for active remote session
    const remoteSession = (window as any).__shiroRemoteSession;
    const remoteCode = remoteSession?.displayCode; // e.g., "chibi-gray"
    this.hudCode = remoteCode || null;

    const L = '\x1b]8;;'; // OSC 8 link prefix
    const E = '\x1b]8;;\x07'; // OSC 8 link end

    // Row 0: Top border — domain + (remote code or version)
    if (remoteCode) {
      // ┌── HOST ──...── CODE ○ ──...──┐
      const codeLen = remoteCode.length;
      const fixed = 10 + hostDisplay.length + codeLen; // ┌── HOST _ fill1 _ CODE _ ○ _ fill2 ┐
      const fill = Math.max(2, W - fixed);
      const fill1 = Math.max(1, Math.floor(fill / 2));
      const fill2 = fill - fill1;
      const linkS = `${L}shiro://remote\x07`;
      this.term.writeln(`\x1b[36m┌── \x1b[1;97m${hostDisplay}\x1b[0m\x1b[36m ${'─'.repeat(fill1)} ${linkS}\x1b[93m${remoteCode} \x1b[90m○\x1b[0m${E}\x1b[36m ${'─'.repeat(fill2)}┐\x1b[0m`);
    } else {
      // ┌── HOST ──...── v0.1.0 #BUILD ──┐
      const version = `v0.1.0 #${build}`;
      const fixed = 4 + hostDisplay.length + 1 + 1 + version.length + 4; // ┌── HOST  ...  version ──┐
      const fill = Math.max(1, W - fixed);
      this.term.writeln(`\x1b[36m┌── \x1b[1;97m${hostDisplay}\x1b[0m\x1b[36m ${'─'.repeat(fill)} \x1b[95m${version}\x1b[0m\x1b[36m ──┐\x1b[0m`);
    }

    // Rows 1-4: what to do first — each command is a link that types it at the prompt
    const link = (text: string, uri: string) => `${L}${uri}\x07\x1b[97m${text}\x1b[0m${E}`;
    const cmdLink = (cmd: string) => link(cmd, offerCommand(cmd));
    const row = (visible: string, rendered: string) =>
      `\x1b[36m│\x1b[0m${rendered}${' '.repeat(Math.max(0, W - 2 - visible.length))}\x1b[36m│\x1b[0m`;
    const entries: Array<[string, string]> = [
      ['claude', 'Claude Code, ready to go'],
      ['gh auth login', 'sign in to GitHub'],
      ['remote start', 'connect an agent (MCP)'],
    ];
    for (const [cmd, desc] of entries) {
      const visible = '  ' + cmd.padEnd(15) + desc;
      this.term.writeln(row(visible, '  ' + cmdLink(cmd) + ' '.repeat(15 - cmd.length) + `\x1b[90m${desc}\x1b[0m`));
    }
    const sep = '\x1b[36m · \x1b[0m';
    const footer = [cmdLink('help'), link('files', offerCommand('finder')), link('github', 'https://github.com/williamsharkey/tabcomputer')].join(sep);
    this.term.writeln(row('  help · files · github', '  ' + footer));

    // Bottom border with 白 (double-width CJK = 2 cols)
    const dashL = 19; // dashes before 白
    const dashR = W - 1 - dashL - 2 - 1; // 43 - 1(└) - 19 - 2(白) - 1(┘) = 20
    this.term.writeln(`\x1b[36m└${'─'.repeat(dashL)}\x1b[97m白\x1b[36m${'─'.repeat(dashR)}┘\x1b[0m`);

    // Row 3: Empty line
    this.term.writeln('');

    // Store HUD state for dynamic updates
    this.hud = {
      startRow,
      lineCount: 7,
      slots: {
        remoteCode: { row: 0, col: 28, width: 20 },
        recStatus: { row: 4, col: 37, width: 5 },
      },
    };

    // Initialize floating HUD panel (shows when terminal HUD scrolls out of view)
    this.initHudPanel();
  }

  /**
   * Check if the HUD is still visible (hasn't scrolled out of buffer).
   */
  isHudVisible(): boolean {
    if (!this.hud) return false;
    const buffer = this.term.buffer.active;
    const scrollback = this.term.options.scrollback || 1000;
    return this.hud.startRow >= buffer.baseY - scrollback;
  }

  /**
   * Check if any part of the HUD is currently visible in the viewport.
   */
  isHudInViewport(): boolean {
    if (!this.hud) return false;
    const buffer = this.term.buffer.active;
    const hudTop = this.hud.startRow - buffer.baseY;
    const hudBottom = hudTop + this.hud.lineCount;
    return hudBottom > 0 && hudTop < this.term.rows;
  }

  /**
   * Update a specific position in the HUD without disturbing terminal content.
   * Does nothing if HUD has scrolled out of view.
   */
  /**
   * True while a command owns the terminal (a full-screen app like Claude Code
   * on the alternate screen, or anything running). In-place banner rewrites
   * would land on top of its output, so they are skipped or sent elsewhere.
   */
  /** Remote code currently drawn in this terminal's banner top row (null = version layout) */
  private hudCode: string | null = null;

  private onAltScreen(): boolean {
    return this.term.buffer.active.type === 'alternate';
  }

  isBusy(): boolean {
    return this.running || this.term.buffer.active.type === 'alternate';
  }

  /**
   * An idle terminal (other than this one) that can show remote status instead,
   * e.g. the shell pane above Claude Code in a split layout.
   */
  private idleSibling(): ShiroTerminal | null {
    for (const t of ShiroTerminal.instances) {
      if (t === this || t.isBusy() || !t.term.element?.isConnected) continue;
      if (t.lineBuffer) continue; // don't redraw over something being typed
      return t;
    }
    return null;
  }

  /** Show the banner in this idle terminal (above a fresh prompt) if it has none visible. */
  private adoptHud() {
    if (this.isHudInViewport()) return;
    this.term.write('\r\x1b[2K');
    this.drawHud();
    this.showPrompt();
  }

  updateHudAt(rowOffset: number, col: number, text: string) {
    if (!this.isHudVisible() || this.isBusy()) return;

    const targetRow = this.hud!.startRow + rowOffset + 1; // +1 because terminal rows are 1-indexed
    this.term.write('\x1b7');                          // Save cursor
    this.term.write(`\x1b[${targetRow};${col}H`);      // Move to position
    this.term.write(text);                             // Write text
    this.term.write('\x1b8');                          // Restore cursor
  }

  /**
   * Update the remote code display in the HUD top border.
   */
  updateHudRemoteCode(code: string | null) {
    // Only a full-screen app blocks this: `remote start` itself runs as a command here
    if (this.onAltScreen()) {
      const other = this.idleSibling();
      if (other) { other.hud && other.isHudInViewport() ? other.updateHudRemoteCode(code) : other.adoptHud(); }
      return;
    }
    if (!this.isHudVisible()) return;

    const W = 43;
    const buffer = this.term.buffer.active;
    const viewportRow = this.hud!.startRow - buffer.baseY + 1;
    if (viewportRow < 1 || viewportRow > this.term.rows) return;

    const hostname = typeof window !== 'undefined' ? window.location.hostname : 'shiro.computer';
    const subdomainMatch = hostname.match(/^([^.]+)\.shiro\.computer$/);
    const displayHost = subdomainMatch ? `${subdomainMatch[1]}.shiro.computer` : (activeProfile().brand?.domain ?? 'shiro.computer');
    const hostDisplay = displayHost.length <= 20 ? displayHost : displayHost.slice(0, 17) + '...';
    const build = buildNumber.trim().padStart(4, '0');

    const L = '\x1b]8;;';
    const E = '\x1b]8;;\x07';

    this.term.write('\x1b7');
    this.term.write(`\x1b[${viewportRow};1H`);
    this.hudCode = code;

    if (code) {
      const codeLen = code.length;
      const fixed = 10 + hostDisplay.length + codeLen;
      const fill = Math.max(2, W - fixed);
      const fill1 = Math.max(1, Math.floor(fill / 2));
      const fill2 = fill - fill1;
      const linkS = `${L}shiro://remote\x07`;
      this.term.write(`\x1b[36m┌── \x1b[1;97m${hostDisplay}\x1b[0m\x1b[36m ${'─'.repeat(fill1)} ${linkS}\x1b[93m${code} \x1b[90m○\x1b[0m${E}\x1b[36m ${'─'.repeat(fill2)}┐\x1b[0m`);
    } else {
      const version = `v0.1.0 #${build}`;
      const fixed = 4 + hostDisplay.length + 1 + 1 + version.length + 4; // same as drawHud
      const fill = Math.max(1, W - fixed);
      this.term.write(`\x1b[36m┌── \x1b[1;97m${hostDisplay}\x1b[0m\x1b[36m ${'─'.repeat(fill)} \x1b[95m${version}\x1b[0m\x1b[36m ──┐\x1b[0m`);
    }
    // Nothing else shares the banner's row; clear what a wider earlier draw left behind
    this.term.write('\x1b[K');

    this.term.write('\x1b8');
  }

  /**
   * Update the remote activity dot in the HUD top border.
   * active=true: green filled ●, active=false: dim empty ○
   */
  updateHudRemoteActivity(active: boolean) {
    if (this.onAltScreen()) {
      const other = this.idleSibling();
      if (other?.hud && other.isHudInViewport()) other.updateHudRemoteActivity(active);
      return;
    }
    if (!this.isHudVisible()) return;

    const remoteSession = (window as any).__shiroRemoteSession;
    if (!remoteSession?.displayCode) return;
    // The dot's column only exists in the code layout; never draw it over the version text
    if (this.hudCode !== remoteSession.displayCode) return;

    const hostname = typeof window !== 'undefined' ? window.location.hostname : 'shiro.computer';
    const subdomainMatch = hostname.match(/^([^.]+)\.shiro\.computer$/);
    const displayHost = subdomainMatch ? `${subdomainMatch[1]}.shiro.computer` : (activeProfile().brand?.domain ?? 'shiro.computer');
    const hostDisplay = displayHost.length <= 20 ? displayHost : displayHost.slice(0, 17) + '...';

    const W = 43;
    const codeLen = remoteSession.displayCode.length;
    const fixed = 10 + hostDisplay.length + codeLen;
    const fill = Math.max(2, W - fixed);
    const fill1 = Math.max(1, Math.floor(fill / 2));
    // Dot column: ┌──(3) + space(1) + host + space(1) + fill1 dashes + space(1) + code + space(1) + dot
    const dotCol = 3 + 1 + hostDisplay.length + 1 + fill1 + 1 + codeLen + 1 + 1; // 1-indexed

    const buffer = this.term.buffer.active;
    const viewportRow = this.hud!.startRow - buffer.baseY + 1;
    if (viewportRow < 1 || viewportRow > this.term.rows) return;

    const linkStart = '\x1b]8;;shiro://remote\x07';
    const linkEnd = '\x1b]8;;\x07';
    const dot = active
      ? `${linkStart}\x1b[32m●\x1b[0m${linkEnd}`   // green filled
      : `${linkStart}\x1b[90m○\x1b[0m${linkEnd}`;   // dim empty

    this.term.write('\x1b7');
    this.term.write(`\x1b[${viewportRow};${dotCol}H`);
    this.term.write(dot);
    this.term.write('\x1b8');
  }

  /**
   * Update the rec status display in the HUD.
   */
  updateHudRecStatus(status: string) {
    if (!this.isHudVisible() || this.isBusy()) return;

    const slot = this.hud!.slots.recStatus;
    const padded = status.padEnd(slot.width);
    this.updateHudAt(slot.row, slot.col, padded);
  }

  /**
   * Initialize the floating HUD panel and scroll detection.
   * When the terminal HUD scrolls out of the viewport, a compact floating
   * widget appears in the top-left corner. Scrolling back hides it.
   */
  private initHudPanel() {
    if (typeof document === 'undefined') return;
    if (this.hudPanel) return; // already initialized

    this.hudPanel = createHudPanel(this.shell);

    // Poll for HUD visibility changes (xterm.js doesn't expose a scroll event
    // reliably for viewport-relative checks, so we use a lightweight interval)
    let wasInViewport = true;
    const check = () => {
      if (!this.hudPanel || !workspaceActive()) return;
      const inViewport = this.isHudInViewport();
      if (inViewport !== wasInViewport) {
        wasInViewport = inViewport;
        if (inViewport) {
          this.hudPanel.hide();
        } else {
          this.hudPanel.show();
        }
      }
    };

    // Check on scroll, linefeed, and periodically as fallback
    this.term.onLineFeed(check);
    this.term.onScroll(check);
    let timer: ReturnType<typeof setInterval> | undefined;
    const off = onWorkspaceActivity(active => {
      clearInterval(timer);
      if (active) { check(); timer = setInterval(check, 500); }
    });
    this.stopHudCheck = () => { clearInterval(timer); off(); };
  }

  // Keep old name as alias for backwards compatibility
  drawBanner() {
    if (this.banner) { this.banner(this); return; }
    this.drawHud();
  }

  private showPrompt() {
    // A program that turned on mouse tracking (Claude Code's any-event mode)
    // and did not turn it off keeps xterm sending a report for every move.
    this.term.write('\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1005l\x1b[?1006l\x1b[?1015l\x1b[?1016l');
    const cwd = this.shell.cwd;
    const home = this.shell.env['HOME'] || '/home/user';
    const displayCwd = cwd.startsWith(home) ? '~' + cwd.slice(home.length) : cwd;
    const user = this.shell.env['USER'] || 'user';
    const hostDisplay = this.getHostDisplay();
    this.term.write(`\x1b[32m${user}@${hostDisplay}\x1b[0m:\x1b[34m${displayCwd}\x1b[0m$ `);
    this.displayedRows = 1;
  }

  /**
   * Execute a command from a remote source (e.g., MCP) and display it in the terminal
   * as if the user typed it. Returns { stdout, stderr, exitCode }.
   */
  async executeRemoteCommand(command: string): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    // Clear existing prompt line before showing remote command
    this.term.write('\r\x1b[K');

    // Show remote prompt: orange user@host, blue cwd, orange ℝ (instead of $)
    const cwd = this.shell.cwd;
    const home = this.shell.env['HOME'] || '/home/user';
    const displayCwd = cwd.startsWith(home) ? '~' + cwd.slice(home.length) : cwd;
    const user = this.shell.env['USER'] || 'user';
    const hostDisplay = this.getHostDisplay();

    // Orange (208) for remote indicator, ℝ (U+211D) as remote symbol
    this.term.write(`\x1b[38;5;208m${user}@${hostDisplay}\x1b[0m:\x1b[34m${displayCwd}\x1b[38;5;208mℝ\x1b[0m `);
    this.term.writeln(command);

    let stdout = '';
    let stderr = '';

    const typed = sessionStart(command, this.shell.cwd);
    let exitCode = 1;
    try {
      exitCode = await this.shell.execute(
        command,
        (s: string) => {
          stdout += s;
          this.term.write(s);
        },
        (s: string) => {
          stderr += s;
          this.term.write(`\x1b[31m${s}\x1b[0m`);
        },
        true, // remote command
      );
    } finally { sessionEnd(typed, exitCode, this.shell.cwd); }

    this.showPrompt();
    return { stdout, stderr, exitCode };
  }

  /**
   * Run `line` in the foreground as if it were typed at the prompt, with no
   * prompt before or after: tabkernel's `claude` in a Linux window
   * (src/desktop/apps/linux.ts) borrows a terminal for one program. Resolves
   * with its status.
   */
  async runForeground(line: string): Promise<number> {
    this.running = true;
    try {
      return await this.runLine(line);
    } finally {
      this.running = false;
    }
  }

  /** The line the user entered that is still running (session restore offers it again), or null at the prompt. */
  foregroundLine: string | null = null;

  /** Run a line the user entered; an agent it starts (claude, codex) is tracked for session restore (agent-resume.ts). */
  private async runLine(line: string): Promise<number> {
    agentResume.lineStarted(this, line, this.shell.cwd, this.shell.env, this.shell.fs);
    this.foregroundLine = line;
    // What `link` makes its script from (src/session-log.ts): the line, where, and how it ended
    const typed = sessionStart(line, this.shell.cwd);
    let status = 1;
    try {
      return status = await this.shell.execute(line, (s: string) => this.term.write(s));
    } finally {
      sessionEnd(typed, status, this.shell.cwd);
      this.foregroundLine = null;
      agentResume.lineEnded(this);
    }
  }

  /**
   * Session restore (src/desktop/session.ts): replace the screen with what the
   * terminal showed before the reload, a dim separator line, then a fresh
   * prompt. Only at the prompt (not while something runs).
   */
  restoreScreen(scrollback: string, note: string): void {
    if (this.running) return;
    this.term.reset();
    // The banner drawn before the reset is gone: its remembered row now lands in
    // the restored text, and the remote status rewrites would print over it
    this.hud = null;
    const text = scrollback.replace(/\r?\n/g, '\r\n');
    if (text) this.term.write(text.endsWith('\r\n') ? text : text + '\r\n');
    // The note as dim shell comments, between the old output and the new prompt
    for (const line of note.split(/\r?\n/)) this.term.write(`\x1b[2m# ${line}\x1b[0m\r\n`);
    this.lineBuffer = '';
    this.cursorPos = 0;
    this.showPrompt();
    this.promptRestored = true;
    this.term.scrollToBottom();
  }

  /** Put a command line on the shell's history (a restored tab's command: Up brings it back) */
  rememberCommand(line: string): void {
    const h = this.shell.history;
    if (!line || h[h.length - 1] === line) return;
    h.push(line);
    this.shell.scheduleHistorySave();
  }

  private async handleInput(data: string) {
    if (this.running && data.includes('\x03')) this.typeAheadDropped = true;
    // A kernel job owns the terminal: everything goes through the pty line
    // discipline (Ctrl-C/Ctrl-Z become SIGINT/SIGTSTP to its process group)
    if (this.tty.jobInForeground) {
      this.tty.pty.input(data);
      return;
    }

    // Stdin passthrough: forward raw data without parsing (e.g., ink/React terminal apps)
    if (this.stdinPassthrough) {
      // Double Ctrl+C force kill: if pressed twice within 1s, force exit
      if (data.includes('\x03') && this.stdinForceExitCallback) {
        const now = Date.now();
        if (now - this.lastCtrlCTime < 1000) {
          this.stdinForceExitCallback();
          return;
        }
        this.lastCtrlCTime = now;
      }
      this.stdinPassthrough(data);
      return;
    }

    // Bracketed paste markers (mode 2004, left on by a program that enabled it)
    // are the program's: a kernel job and a passthrough program get them above,
    // as Claude Code needs them to see a paste (a pasted image path becomes an
    // attachment only in one). For the line editor and the builtins below, the
    // text is what counts.
    if (data.includes('\x1b[20')) data = data.replace(/\x1b\[20[01]~/g, '');

    // Raw mode: send all keystrokes directly to the callback (e.g., vi editor)
    if (this.rawModeCallback) {
      // Parse escape sequences for raw mode
      for (let i = 0; i < data.length; i++) {
        const ch = data[i];

        // Handle escape sequences. An unknown one (a mouse report) is dropped whole.
        if (ch === '\x1b' && (data[i + 1] === '[' || data[i + 1] === 'O')) {
          const end = csiEnd(data, i);
          const seq = data.slice(i, end + 1);
          const final = data[end];
          i = end;
          if (final === 'A') { this.rawModeCallback('ArrowUp'); continue; }
          if (final === 'B') { this.rawModeCallback('ArrowDown'); continue; }
          if (final === 'C') { this.rawModeCallback('ArrowRight'); continue; }
          if (final === 'D') { this.rawModeCallback('ArrowLeft'); continue; }
          if (final === 'H') { this.rawModeCallback('Home'); continue; }
          if (final === 'F') { this.rawModeCallback('End'); continue; }
          if (final === '~' && csiFirstParam(seq) === 3) { this.rawModeCallback('Delete'); continue; }
          continue;
        }

        // Handle special characters
        if (ch === '\x1b') { this.rawModeCallback('Escape'); continue; }
        if (ch === '\r' || ch === '\n') { this.rawModeCallback('Enter'); continue; }
        if (ch === '\x7f' || ch === '\b') { this.rawModeCallback('Backspace'); continue; }
        if (ch === '\t') { this.rawModeCallback('Tab'); continue; }
        if (ch === '\x03') { this.rawModeCallback('Ctrl+C'); continue; }

        // Map Ctrl+A through Ctrl+Z (code 1-26, skip 3=Ctrl+C, 9=Tab, 10=\n, 13=\r already handled)
        const code = ch.charCodeAt(0);
        if (code >= 1 && code <= 26 && code !== 3 && code !== 9 && code !== 10 && code !== 13) {
          this.rawModeCallback('Ctrl+' + String.fromCharCode(code + 64));
          continue;
        }

        // Regular character
        this.rawModeCallback(ch);
      }
      return;
    }

    // When a command is running and Spirit is waiting for user input,
    // route keystrokes to the user-input buffer instead of the shell.
    if (this.running) {
      // Ctrl+C → abort current command via shell's abort controller + fire INT trap
      if (data.includes('\x03')) {
        if (this.shell.abortController) {
          this.shell.abortController.abort();
          this.term.write('^C\r\n');
          // Fire INT trap if set
          const intTrap = this.shell.traps.get('INT');
          if (intTrap) {
            this.shell.execute(intTrap, (s: string) => this.term.write(s)).catch(() => {});
          }
        }
        // Allow Ctrl+C to force-kill (double press)
        if (this.stdinForceExitCallback) {
          const now = Date.now();
          if (now - this.lastCtrlCTime < 1000) {
            this.stdinForceExitCallback();
            return;
          }
          this.lastCtrlCTime = now;
        }
      }
      if (this.userInputCallback) {
        this.handleUserInput(data);
      } else {
        // Queue input for delivery when stdinPassthrough is re-enabled
        // (ink briefly disables raw mode between render cycles)
        this.pendingStdinInput.push(data);
      }
      return;
    }

    // Handle reverse history search mode (Ctrl+R)
    if (this.reverseSearchMode) {
      this.handleReverseSearchInput(data);
      return;
    }

    for (let i = 0; i < data.length; i++) {
      const ch = data[i];

      if (ch === '\x04' && !this.lineBuffer && this.onExit) {
        this.onExit();
        return;
      }

      if (ch === '\r' || ch === '\n') {
        this.term.writeln('');
        this.historyIndex = -1;
        this.savedLine = '';
        if (this.onExit && /^\s*(exit|logout)(\s+\d+)?\s*$/.test(this.lineBuffer)) {
          this.lineBuffer = '';
          this.cursorPos = 0;
          this.onExit();
          return;
        }

        // The rest of a paste, and keys typed while the command runs, are type-ahead:
        // a command that reads the terminal gets them first, the prompt the rest
        let ahead = data.slice(i + 1);
        // An open if/quote/here-doc: read more lines first, with the "> " prompt (bash's PS2)
        const whole = this.continuation === null ? this.lineBuffer : `${this.continuation}\n${this.lineBuffer}`;
        if ((this.continuation !== null || this.lineBuffer.trim()) && needsMoreInput(whole)) {
          this.continuation = whole;
          this.lineBuffer = '';
          this.cursorPos = 0;
          this.term.write('> ');
          this.displayedRows = 1;
          if (ch === '\r' && data[i + 1] === '\n') i++;
          continue;
        }
        this.continuation = null;
        this.lineBuffer = whole;
        if (ch === '\r' && ahead.startsWith('\n')) ahead = ahead.slice(1);
        if (this.lineBuffer.trim()) {
          if (ahead) this.pendingStdinInput.push(ahead);
          this.typeAheadDropped = false;
          this.running = true;
          try {
            await this.runLine(this.lineBuffer);
          } finally {
            this.running = false;
          }
          ahead = this.pendingStdinInput.join('');
          this.pendingStdinInput = [];
          // (what a job left unread on the tty)
          const unread = this.tty.pty.takeInput();
          if (unread.length) ahead += new TextDecoder().decode(unread);
          if (this.typeAheadDropped) ahead = '';
        }
        this.lineBuffer = '';
        this.cursorPos = 0;
        this.showPrompt();
        if (ahead) await this.handleInput(ahead);
        return;
      }

      // Backspace
      if (ch === '\x7f' || ch === '\b') {
        if (this.cursorPos > 0) {
          const deletingAtEnd = this.cursorPos === this.lineBuffer.length;
          this.lineBuffer = this.lineBuffer.slice(0, this.cursorPos - 1) + this.lineBuffer.slice(this.cursorPos);
          this.cursorPos--;

          // Optimization: if deleting at end, just backspace and clear
          if (deletingAtEnd) {
            this.term.write('\b \b'); // Move back, write space, move back again
          } else {
            this.redrawLine();
          }
        }
        continue;
      }

      // Escape sequences. A mouse report (`ESC [ < btn ; col ; row M`) is
      // dropped whole: skipping only the `ESC [ <` typed `35;11;37M` at the prompt.
      if (ch === '\x1b' && (data[i + 1] === '[' || data[i + 1] === 'O')) {
        const end = csiEnd(data, i);
        const seq = data.slice(i, end + 1);
        const final = data[end];
        i = end;
        if (final === 'A') { // Up arrow - history
          if (this.shell.history.length > 0) {
            if (this.historyIndex === -1) {
              this.savedLine = this.lineBuffer;
              this.historyIndex = this.shell.history.length - 1;
            } else if (this.historyIndex > 0) {
              this.historyIndex--;
            }
            this.lineBuffer = this.shell.history[this.historyIndex];
            this.cursorPos = this.lineBuffer.length;
            this.redrawLine();
          }
          continue;
        }
        if (final === 'B') { // Down arrow
          if (this.historyIndex !== -1) {
            this.historyIndex++;
            if (this.historyIndex >= this.shell.history.length) {
              this.historyIndex = -1;
              this.lineBuffer = this.savedLine;
            } else {
              this.lineBuffer = this.shell.history[this.historyIndex];
            }
            this.cursorPos = this.lineBuffer.length;
            this.redrawLine();
          }
          continue;
        }
        if (final === 'C') { // Right arrow
          if (this.cursorPos < this.lineBuffer.length) {
            this.cursorPos++;
            this.term.write('\x1b[C');
          }
          continue;
        }
        if (final === 'D') { // Left arrow
          if (this.cursorPos > 0) {
            this.cursorPos--;
            this.term.write('\x1b[D');
          }
          continue;
        }
        // Home (H) / End (F)
        if (final === 'H') { this.cursorPos = 0; this.redrawLine(); continue; }
        if (final === 'F') { this.cursorPos = this.lineBuffer.length; this.redrawLine(); continue; }
        // Delete key: \x1b[3~
        if (final === '~' && csiFirstParam(seq) === 3) {
          if (this.cursorPos < this.lineBuffer.length) {
            this.lineBuffer = this.lineBuffer.slice(0, this.cursorPos) + this.lineBuffer.slice(this.cursorPos + 1);
            this.redrawLine();
          }
          continue;
        }
        continue;
      }

      // Ctrl+C
      if (ch === '\x03') {
        this.term.writeln('^C');
        this.lineBuffer = '';
        this.cursorPos = 0;
        this.continuation = null;
        this.showPrompt();
        return;
      }

      // Ctrl+L (clear)
      if (ch === '\x0c') {
        this.term.write('\x1b[2J\x1b[H');
        this.showPrompt();
        this.term.write(this.lineBuffer);
        const totalChars = this.promptVisualLength() + this.lineBuffer.length;
        this.displayedRows = Math.max(1, Math.ceil(totalChars / this.term.cols));
        continue;
      }

      // Ctrl+A (home)
      if (ch === '\x01') {
        this.cursorPos = 0;
        this.redrawLine();
        continue;
      }

      // Ctrl+E (end)
      if (ch === '\x05') {
        this.cursorPos = this.lineBuffer.length;
        this.redrawLine();
        continue;
      }

      // Ctrl+U (clear line)
      if (ch === '\x15') {
        this.lineBuffer = '';
        this.cursorPos = 0;
        this.redrawLine();
        continue;
      }

      // Ctrl+K (kill to end)
      if (ch === '\x0b') {
        this.lineBuffer = this.lineBuffer.slice(0, this.cursorPos);
        this.redrawLine();
        continue;
      }

      // Ctrl+W (delete word backward)
      if (ch === '\x17') {
        const before = this.lineBuffer.slice(0, this.cursorPos);
        const after = this.lineBuffer.slice(this.cursorPos);
        const trimmed = before.replace(/\S+\s*$/, '');
        this.lineBuffer = trimmed + after;
        this.cursorPos = trimmed.length;
        this.redrawLine();
        continue;
      }

      // Ctrl+R (reverse history search)
      if (ch === '\x12') {
        this.startReverseSearch();
        continue;
      }

      // Tab (basic completion)
      if (ch === '\t') {
        await this.tabComplete();
        continue;
      }

      // Regular character
      if (ch >= ' ') {
        const insertingAtEnd = this.cursorPos === this.lineBuffer.length;
        this.lineBuffer = this.lineBuffer.slice(0, this.cursorPos) + ch + this.lineBuffer.slice(this.cursorPos);
        this.cursorPos++;

        // Optimization: if inserting at end, just write the character
        if (insertingAtEnd) {
          this.term.write(ch);
          // Update displayed row count when content may have wrapped to a new row
          const totalChars = this.promptVisualLength() + this.lineBuffer.length;
          this.displayedRows = Math.max(1, Math.ceil(totalChars / this.term.cols));
        } else {
          // Otherwise redraw the rest of the line
          this.redrawLine();
        }
      }
    }
  }

  /**
   * Handle keystrokes while Spirit is waiting for user input.
   * Supports basic line editing (backspace, enter, Ctrl+C).
   */
  private handleUserInput(data: string) {
    for (let i = 0; i < data.length; i++) {
      const ch = data[i];

      if (ch === '\r' || ch === '\n') {
        this.term.writeln('');
        const cb = this.userInputCallback!;
        const input = this.userInputBuffer;
        this.userInputCallback = null;
        this.userInputBuffer = '';
        this.userInputCursorPos = 0;
        // (the rest of a paste is still type-ahead)
        if (i + 1 < data.length) this.pendingStdinInput.unshift(data.slice(i + 1));
        cb(input);
        return;
      }

      // Ctrl+C — cancel input with empty string
      if (ch === '\x03') {
        this.term.writeln('^C');
        const cb = this.userInputCallback!;
        this.userInputCallback = null;
        this.userInputBuffer = '';
        this.userInputCursorPos = 0;
        cb('');
        return;
      }

      // Backspace
      if (ch === '\x7f' || ch === '\b') {
        if (this.userInputCursorPos > 0) {
          this.userInputBuffer = this.userInputBuffer.slice(0, this.userInputCursorPos - 1) + this.userInputBuffer.slice(this.userInputCursorPos);
          this.userInputCursorPos--;
          this.term.write('\b \b');
        }
        continue;
      }

      // Skip a whole escape sequence (a mouse report is not a typed character)
      if (ch === '\x1b' && (data[i + 1] === '[' || data[i + 1] === 'O')) {
        i = csiEnd(data, i);
        continue;
      }

      // Regular character
      if (ch >= ' ') {
        this.userInputBuffer = this.userInputBuffer.slice(0, this.userInputCursorPos) + ch + this.userInputBuffer.slice(this.userInputCursorPos);
        this.userInputCursorPos++;
        this.term.write(ch);
      }
    }
  }

  private getHostDisplay(): string {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : 'shiro.computer';
    const subdomainMatch = hostname.match(/^([^.]+)\.shiro\.computer$/);
    return subdomainMatch ? subdomainMatch[1] : activeProfile().hostname;
  }

  private promptVisualLength(): number {
    if (this.continuation !== null) return 2; // "> "
    const user = this.shell.env['USER'] || 'user';
    const home = this.shell.env['HOME'] || '/home/user';
    const displayCwd = this.shell.cwd.startsWith(home) ? '~' + this.shell.cwd.slice(home.length) : this.shell.cwd;
    const hostDisplay = this.getHostDisplay();
    // "user@host:cwd$ "
    return user.length + '@'.length + hostDisplay.length + ':'.length + displayCwd.length + '$ '.length;
  }

  private redrawLine() {
    const cols = this.term.cols;

    // Move cursor to the start of the first row of the old content
    let output = '';
    if (this.displayedRows > 1) {
      output += `\x1b[${this.displayedRows - 1}A`; // move up
    }
    output += '\r\x1b[J'; // carriage return + erase from cursor to end of screen

    // Add prompt
    const user = this.shell.env['USER'] || 'user';
    const home = this.shell.env['HOME'] || '/home/user';
    const displayCwd = this.shell.cwd.startsWith(home) ? '~' + this.shell.cwd.slice(home.length) : this.shell.cwd;
    const hostDisplay = this.getHostDisplay();
    output += this.continuation !== null ? '> ' : `\x1b[32m${user}@${hostDisplay}\x1b[0m:\x1b[34m${displayCwd}\x1b[0m$ `;

    // Add input buffer (strip any control chars that leaked from interactive programs)
    const safeBuffer = this.lineBuffer.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
    output += safeBuffer;

    // Calculate how many rows the new content occupies
    const totalChars = this.promptVisualLength() + this.lineBuffer.length;
    this.displayedRows = Math.max(1, Math.ceil(totalChars / cols));

    // Move cursor to correct position
    const diff = this.lineBuffer.length - this.cursorPos;
    if (diff > 0) {
      output += `\x1b[${diff}D`;
    }

    // Write everything at once
    this.term.write(output);
  }

  /**
   * Start reverse history search mode (Ctrl+R)
   */
  private startReverseSearch(): void {
    this.reverseSearchMode = true;
    this.reverseSearchQuery = '';
    this.reverseSearchIndex = this.shell.history.length; // Start searching from most recent
    this.redrawReverseSearchLine();
  }

  /**
   * Exit reverse search mode
   */
  private exitReverseSearch(accept: boolean): void {
    this.reverseSearchMode = false;
    if (accept && this.reverseSearchIndex >= 0 && this.reverseSearchIndex < this.shell.history.length) {
      this.lineBuffer = this.shell.history[this.reverseSearchIndex];
      this.cursorPos = this.lineBuffer.length;
    }
    this.reverseSearchQuery = '';
    this.reverseSearchIndex = -1;
    this.redrawLine();
  }

  /**
   * Search history backwards for the query
   */
  private findPreviousMatch(): void {
    if (this.reverseSearchQuery === '') return;

    const query = this.reverseSearchQuery.toLowerCase();
    for (let i = this.reverseSearchIndex - 1; i >= 0; i--) {
      if (this.shell.history[i].toLowerCase().includes(query)) {
        this.reverseSearchIndex = i;
        return;
      }
    }
    // No match found, don't change index
  }

  /**
   * Find the most recent match from the current search position
   */
  private findLatestMatch(): void {
    if (this.reverseSearchQuery === '') {
      this.reverseSearchIndex = this.shell.history.length;
      return;
    }

    const query = this.reverseSearchQuery.toLowerCase();
    for (let i = Math.min(this.reverseSearchIndex, this.shell.history.length - 1); i >= 0; i--) {
      if (this.shell.history[i].toLowerCase().includes(query)) {
        this.reverseSearchIndex = i;
        return;
      }
    }
    this.reverseSearchIndex = -1; // No match
  }

  /**
   * Redraw the reverse search prompt and match
   */
  private redrawReverseSearchLine(): void {
    const cols = this.term.cols;
    const matchText = this.reverseSearchIndex >= 0 && this.reverseSearchIndex < this.shell.history.length
      ? this.shell.history[this.reverseSearchIndex]
      : '';

    // Build the search line: (reverse-i-search)`query': match
    const prefix = this.reverseSearchIndex >= 0 ? '(reverse-i-search)' : '(failing reverse-i-search)';
    const display = `${prefix}\`${this.reverseSearchQuery}': ${matchText}`;

    // Clear line and show search
    let output = '\r';
    output += ' '.repeat(cols); // Clear line
    output += '\r';
    output += display.slice(0, cols - 1);

    this.term.write(output);
  }

  /**
   * Handle input while in reverse search mode
   */
  private handleReverseSearchInput(data: string): void {
    for (let i = 0; i < data.length; i++) {
      const ch = data[i];

      // Enter - accept current match
      if (ch === '\r' || ch === '\n') {
        this.exitReverseSearch(true);
        this.term.writeln('');
        if (this.lineBuffer.trim()) {
          this.running = true;
          this.runLine(this.lineBuffer).then(() => {
            this.running = false;
            this.lineBuffer = '';
            this.cursorPos = 0;
            this.showPrompt();
          });
        } else {
          this.lineBuffer = '';
          this.cursorPos = 0;
          this.showPrompt();
        }
        return;
      }

      // Escape or Ctrl+G - cancel search
      if (ch === '\x1b' || ch === '\x07') {
        this.exitReverseSearch(false);
        return;
      }

      // Ctrl+C - cancel and clear
      if (ch === '\x03') {
        this.exitReverseSearch(false);
        this.term.writeln('^C');
        this.lineBuffer = '';
        this.cursorPos = 0;
        this.showPrompt();
        return;
      }

      // Ctrl+R - search backwards for next match
      if (ch === '\x12') {
        this.findPreviousMatch();
        this.redrawReverseSearchLine();
        continue;
      }

      // Backspace - remove last char from query
      if (ch === '\x7f' || ch === '\b') {
        if (this.reverseSearchQuery.length > 0) {
          this.reverseSearchQuery = this.reverseSearchQuery.slice(0, -1);
          this.reverseSearchIndex = this.shell.history.length;
          this.findLatestMatch();
        }
        this.redrawReverseSearchLine();
        continue;
      }

      // Regular character - add to search query
      if (ch >= ' ') {
        this.reverseSearchQuery += ch;
        this.findLatestMatch();
        this.redrawReverseSearchLine();
        continue;
      }
    }
  }

  /**
   * Find the longest common prefix among strings
   */
  private findCommonPrefix(strings: string[]): string {
    if (strings.length === 0) return '';
    if (strings.length === 1) return strings[0];

    let prefix = strings[0];
    for (let i = 1; i < strings.length; i++) {
      while (!strings[i].startsWith(prefix)) {
        prefix = prefix.slice(0, -1);
        if (prefix === '') return '';
      }
    }
    return prefix;
  }

  /**
   * Get available executables from node_modules/.bin
   */
  private async getBinExecutables(): Promise<string[]> {
    const bins: string[] = [];

    // Walk up from cwd looking for node_modules/.bin
    let dir = this.shell.cwd;
    while (dir !== '/') {
      const binDir = `${dir}/node_modules/.bin`;
      try {
        const entries = await this.shell.fs.readdir(binDir);
        bins.push(...entries);
      } catch {
        // No bin directory at this level
      }
      const parent = dir.substring(0, dir.lastIndexOf('/')) || '/';
      if (parent === dir) break;
      dir = parent;
    }

    // Also check root node_modules/.bin
    try {
      const entries = await this.shell.fs.readdir('/node_modules/.bin');
      bins.push(...entries);
    } catch {
      // No root bin directory
    }

    return [...new Set(bins)]; // Deduplicate
  }

  // Subcommands for common tools
  private static readonly GIT_SUBCOMMANDS = [
    'add', 'branch', 'checkout', 'clone', 'commit', 'diff', 'fetch',
    'init', 'log', 'merge', 'pull', 'push', 'rebase', 'remote',
    'reset', 'restore', 'rm', 'show', 'stash', 'status', 'switch', 'tag'
  ];

  private static readonly NPM_SUBCOMMANDS = [
    'cache', 'i', 'init', 'install', 'list', 'ls', 'remove', 'rm',
    'run', 'test', 'uninstall', '--version'
  ];

  private static readonly SHIRO_SUBCOMMANDS = [
    'config'
  ];

  private static readonly SHIRO_CONFIG_SUBCOMMANDS = [
    'get', 'list', 'set'
  ];

  private async tabComplete() {
    const before = this.lineBuffer.slice(0, this.cursorPos);
    const parts = before.split(/\s+/).filter(p => p.length > 0);
    const partial = parts[parts.length - 1] || '';
    const isFirstWord = parts.length <= 1;

    // Helper to apply completion
    const applyCompletion = (completion: string, suffix = ' ') => {
      const toAdd = completion + suffix;
      this.lineBuffer = this.lineBuffer.slice(0, this.cursorPos) + toAdd + this.lineBuffer.slice(this.cursorPos);
      this.cursorPos += toAdd.length;
      this.redrawLine();
    };

    // Helper to show matches and apply common prefix
    const showMatches = (matches: string[]) => {
      if (matches.length === 0) return;

      if (matches.length === 1) {
        applyCompletion(matches[0].slice(partial.length));
      } else {
        // Complete to common prefix if longer than current partial
        const commonPrefix = this.findCommonPrefix(matches);
        if (commonPrefix.length > partial.length) {
          applyCompletion(commonPrefix.slice(partial.length), '');
        } else {
          // Show all matches
          this.term.writeln('');
          this.term.writeln(matches.join('  '));
          this.showPrompt();
          this.term.write(this.lineBuffer);
        }
      }
    };

    // Check programmable completion specs first
    if (!isFirstWord) {
      const command = parts[0];
      const spec = this.shell.completionSpecs.get(command);
      if (spec) {
        if (spec.words) {
          const matches = spec.words.filter(w => w.startsWith(partial));
          if (matches.length > 0) {
            showMatches(matches);
            return;
          }
        }
        if (spec.funcName && spec.funcName in this.shell.functions) {
          // Set COMP_WORDS, COMP_CWORD, COMP_LINE, then call the function
          this.shell.arrays.set('COMP_WORDS', parts);
          this.shell.env['COMP_CWORD'] = String(parts.length - 1);
          this.shell.env['COMP_LINE'] = before;
          this.shell.arrays.set('COMPREPLY', []);
          let funcOut = '';
          await this.shell.execute(spec.funcName, (s: string) => { funcOut += s; });
          const reply = this.shell.arrays.get('COMPREPLY') || [];
          if (reply.length > 0) {
            showMatches(reply);
            return;
          }
        }
      }
    }

    // Check for subcommand completion
    if (!isFirstWord) {
      const command = parts[0];

      // Git subcommand completion
      if (command === 'git' && parts.length === 2) {
        const matches = ShiroTerminal.GIT_SUBCOMMANDS.filter(s => s.startsWith(partial));
        if (matches.length > 0) {
          showMatches(matches);
          return;
        }
      }

      // npm subcommand completion
      if (command === 'npm' && parts.length === 2) {
        const matches = ShiroTerminal.NPM_SUBCOMMANDS.filter(s => s.startsWith(partial));
        if (matches.length > 0) {
          showMatches(matches);
          return;
        }
      }

      // tabcomputer (or shiro) config subcommand completion
      if (command === 'tabcomputer' || command === 'shiro') {
        if (parts.length === 2) {
          const matches = ShiroTerminal.SHIRO_SUBCOMMANDS.filter(s => s.startsWith(partial));
          if (matches.length > 0) {
            showMatches(matches);
            return;
          }
        } else if (parts.length === 3 && parts[1] === 'config') {
          const matches = ShiroTerminal.SHIRO_CONFIG_SUBCOMMANDS.filter(s => s.startsWith(partial));
          if (matches.length > 0) {
            showMatches(matches);
            return;
          }
        } else if (parts.length === 4 && parts[1] === 'config' && (parts[2] === 'get' || parts[2] === 'set')) {
          const configKeys = ['api_key', 'github_token'];
          const matches = configKeys.filter(s => s.startsWith(partial));
          if (matches.length > 0) {
            showMatches(matches);
            return;
          }
        }
      }

      // Environment variable completion ($VAR)
      if (partial.startsWith('$')) {
        const varPrefix = partial.slice(1);
        const envVars = Object.keys(this.shell.env).filter(v => v.startsWith(varPrefix));
        if (envVars.length > 0) {
          const matches = envVars.map(v => '$' + v);
          showMatches(matches);
          return;
        }
      }
    }

    if (isFirstWord) {
      // Command completion - include both built-in commands and npm bin executables
      const cmds = this.shell.commands.list().map(c => c.name);
      const bins = await this.getBinExecutables();
      const allCommands = [...new Set([...cmds, ...bins])].sort();
      const matches = allCommands.filter(c => c.startsWith(partial));
      showMatches(matches);
    } else {
      // File path completion
      let dir: string, prefix: string;
      if (partial.includes('/')) {
        const lastSlash = partial.lastIndexOf('/');
        dir = this.shell.fs.resolvePath(partial.slice(0, lastSlash) || '/', this.shell.cwd);
        prefix = partial.slice(lastSlash + 1);
      } else {
        dir = this.shell.cwd;
        prefix = partial;
      }

      try {
        const entries = await this.shell.fs.readdir(dir);
        const matches = entries.filter(e => e.startsWith(prefix));
        if (matches.length === 1) {
          const completion = matches[0].slice(prefix.length);
          const fullPath = this.shell.fs.resolvePath(
            (partial.includes('/') ? partial.slice(0, partial.lastIndexOf('/') + 1) : '') + matches[0],
            this.shell.cwd
          );
          const stat = await this.shell.fs.stat(fullPath).catch(() => null);
          const suffix = stat?.isDirectory() ? '/' : ' ';
          applyCompletion(completion, suffix);
        } else if (matches.length > 1) {
          // Complete to common prefix
          const commonPrefix = this.findCommonPrefix(matches);
          if (commonPrefix.length > prefix.length) {
            applyCompletion(commonPrefix.slice(prefix.length), '');
          } else {
            this.term.writeln('');
            this.term.writeln(matches.join('  '));
            this.showPrompt();
            this.term.write(this.lineBuffer);
          }
        }
      } catch {
        // No completions available
      }
    }
  }
}
