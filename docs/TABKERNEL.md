# tabkernel

tabkernel is tabcomputer with a real Linux kernel running beside its own. It is
the `tabkernel` profile: open https://tabcomputer.com/?profile=tabkernel (the
choice is remembered; `?profile=` with no value goes back). Everything
tabcomputer has stays, and three things are added:

- **The Linux app** (in the dock, after Terminal): a terminal on Debian 13 for
  arm64, running on [unkernel](https://github.com/pithings/unkernel). That is
  the Linux kernel compiled to WebAssembly, with an arm64 emulator for user
  space, in Web Workers. `apt`, `git`, compilers and Debian's other packages
  are the real programs. The first window boots the machine; later windows open
  new shells on it.
- **`linux`** in tabcomputer's own shell: `linux` opens a window, `linux CMD`
  runs a command in Linux (`bash -c`) with its output and exit status, and
  `linux status` reports whether the machine runs.
- **`claude` in a Linux window.** It runs Claude Code on the page's JavaScript
  engine, in that window and in the same folder, so it starts and types as fast
  as in tabcomputer's Terminal. Its Bash tool runs commands in Linux.

The idea: an agent runs best on the browser's own JavaScript engine (Claude
Code reaches its prompt in about 0.6 s there, against about 10 s as unkernel's
arm64 program), and the tools it calls run best on a real kernel (Debian's
programs, unmodified).

## How it fits together

```
 page (tabcomputer)                              Web Workers (unkernel)
 ─────────────────                               ──────────────────────
 Linux window (xterm) ── pty over vsock ───────▶ login shell (bash), user `user`
 `claude` ◀── host command /run/kw/bin/claude ── typed in that shell
 Claude Code (--vm) in a terminal over the window
   Bash tool: CLAUDE_CODE_SHELL=
   /usr/libexec/tabkernel/tabkernel-bash ── spawn bash ARGS ──▶ bash in Linux
 tabcomputer's /home/user ◀── 9p (tabfs.ts) ──── the guest's /home/user
 server.mjs /wisp (the TCP relay's policy) ◀──── the guest's TCP (Wisp)
 server.mjs /unkernel/TAG/debian.erofs ◀──────── the root image, by byte range
```

| Part | Where | What it does |
| --- | --- | --- |
| The machine | `src/tabkernel/vm.ts` | `bootLinux()` boots one machine per tab on first use: up to 4 CPUs (one fewer than the host has; 1 without cross-origin isolation), 1 GiB of memory (512 MiB on a device reporting 4 GB or less), Debian's image as the root under an overlay, and a data disk for the overlay's changes. The data disk is kept in OPFS (IndexedDB where OPFS is refused). One tab holds it at a time, through the Web Lock `tabkernel-data`; another tab boots without it and says that its changes are lost when it closes. The SDK is a lazy chunk, and the kernel file is 3.9 MB with brotli (12.7 MB as it is). |
| The shared home | `src/tabkernel/tabfs.ts` | tabcomputer's `/home/user` is mounted over the guest's `/home/user`, so a file is the same at the same path on both sides, and Files, Code and tabcomputer's shell see what Linux does. tabcomputer's files are whole files in IndexedDB. The guest reads and writes at offsets, so an open file is read whole on first use, its writes change that copy, and the copy is written back 40 ms after a change, on fsync, on close, before its path is renamed or removed, and before the Bash bridge answers. |
| The Bash bridge | `src/tabkernel/bridge.ts` | `tabkernel-bash ARGS` (a builtin; its file is `/usr/libexec/tabkernel/tabkernel-bash`, whose name has `bash` in it, as Claude Code requires of `CLAUDE_CODE_SHELL`) runs `bash ARGS` in Linux in the caller's folder (the home folder when the caller is outside it). It passes stdin through, streams stdout and stderr back, passes signals on, and returns bash's status. The environment is the caller's without the page's own variables (`TABCOMPUTER_*`, `NODE_OPTIONS`, ...), with the guest's `PATH`, `HOME`, `USER` and `SHELL`. |
| `claude` | `bridge.ts`, `src/desktop/apps/linux.ts` | In a Linux window, `claude ARGS` puts tabcomputer's terminal over the window and runs `claude ARGS` there, with `CLAUDE_CODE_SHELL` set to the bridge and `CLAUDE_CODE_TMPDIR=/home/user/.cache/tabkernel/tmp`. The Bash tool's snapshot and status files are then in the shared home. When Claude Code exits, the window is Linux again and `claude`'s status is Claude Code's. |
| The network | `server.mjs` `/wisp` | unkernel's worker takes only a Wisp server, so `/wisp` is the TCP relay (`/tcp`) speaking Wisp v1. Every stream gets the relay's policy: the allowed ports (22, 80, 443 and 9418 by default), the address block lists checked after resolving with the checked address dialed, the per-IP and global connection caps, the connect rate, the per-IP byte bucket and hourly budget, the per-stream byte cap, and the idle and lifetime timeouts. The WebSocket needs an allowed Origin and a relay token; `POST /tcp/token?use=wisp` gives one that lasts a day, because the client reconnects with the URL it was given. There is no UDP: such a stream is closed with 0x48, and the guest's names resolve on the server. |
| The image | `server.mjs` `/unkernel/` | `/unkernel/TAG/distros.json` and `/unkernel/TAG/NAME.erofs` are fetched once from unkernel's GitHub release and kept only when the image matches the release's `distros.json` (size and SHA-256). Images are served with Range and cached by the browser as immutable. `TABCOMPUTER_UNKERNEL=0` turns this off, `TABCOMPUTER_UNKERNEL_CACHE` is the directory, and `TABCOMPUTER_UNKERNEL_KEEP` (2) is how many releases stay. |

## Measured

`tests/browser/tabkernel.mjs` on an Apple M3 (8 GB) in Chrome, against a local
build (2026-11-30):

| What | Time |
| --- | ---: |
| First `linux` command, Linux booting with it (4 CPUs, 1 GiB) | 1.4–1.7 s |
| A `linux` command once it runs | 0.01 s |
| `curl https://example.com` from Linux, through `/wisp` | 0.5 s |
| A Linux window to its prompt, machine running | 0.1 s |
| `apt-get install git` in Linux, through the relay | 11.9 s |
| `claude` in a Linux window to Claude Code's prompt (preinstalled) | 0.6–0.7 s |
| First `linux` command after a reload (boot again, disk kept) | 0.7 s |

For comparison, the same Claude Code release run as unkernel's own arm64
program (`claude` installed in the guest) reached its prompt in 9 to 12 s, and
typing took 135 to 200 ms per key, with pauses of seconds.

## Limits

- **Only the home folder is shared.** Start `claude` in `/home/user` or a
  folder in it; elsewhere it says so. A command the Bash bridge runs from
  outside the home folder runs in the home folder.
- **Claude Code's own subprocesses run in tabcomputer.** It runs `git` and `rg`
  directly, without a shell, as tabcomputer's programs, on the same files.
  Only its Bash tool runs in Linux.
- **Files in the home folder go through 9p and IndexedDB.** `git` and editing
  are fast enough. Installing thousands of small files into the home folder
  (a `node_modules`, `pip install --user`) is slower than elsewhere on the
  guest's disk.
- **The guest can read the home folder,** which includes tabcomputer's
  sign-ins under `~/.claude` and `~/.config`. It is the same computer, run by
  the same person; anything that should not see them should not run there.
- **One machine per tab, and one tab with the disk.**
- **Browsers:** WebAssembly JSPI is required. It is in Chrome and Edge 137 or
  later, Firefox 153 or later, and Safari 27 or later (unkernel's README).
  Elsewhere the Linux window says what is missing, and the rest of tabcomputer
  works as usual.
- **No inbound connections** to the guest, no UDP beyond DNS, and no IPv6
  (unkernel's Known limits).

## Versions and licenses

`UNKERNEL_RELEASE` in `src/tabkernel/vm.ts` names unkernel's release, and the
npm package in `package.json` is the same version: the kernel file comes from
the package and the Debian image from that release. Change the three together,
along with `public/licenses/unkernel/`.

unkernel's SDK is MIT. The kernel file is GPL-2.0: Linux with unkernel's patches
and its emulator, and Alpine's busybox. tabcomputer serves the kernel file
unmodified, with unkernel's `LICENSE`, `LICENSE-MIT` and `THIRD-PARTY.md` and a
pointer to the corresponding source at `/licenses/unkernel/`. The Debian image's
packages keep their own licenses.

## Tests

- `tests/tests/shiro-vitest/tabkernel.test.ts`: `/wisp` driven by unkernel's own
  Wisp client (Origin and token, a stream both ways, a refused port and
  address, a 300 KB write), the `/unkernel/` request shapes, the shared home's
  adapter on tabcomputer's FileSystem, the bridge's file, and the guest's
  environment and size.
- `tests/browser/tabkernel.mjs`: the whole profile in Chromium (above), with
  the times. It needs a build, a server with the relay on for the page's
  origin, and unkernel's image from GitHub, which is fetched once.
