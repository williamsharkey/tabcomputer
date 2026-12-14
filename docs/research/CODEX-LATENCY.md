# Codex latency in tabcomputer

Measured 2026-12-14 in the existing desktop.tabcomputer.com session. The prompt
was `echo hello`. Both machines used Codex CLI 0.177.4. The in-tab command
selected the Mac's model setting (`gpt-6.3-astra`) and high reasoning effort.
No sign-in material moved between machines.

## On-demand launch in build 1066

In seven alternating fresh Chromium profiles per build on this Mac, median
first contentful paint took 222 ms before the change and 221 ms after.
The desktop-ready mark was 140 ms and 133 ms. Page load took 101 ms and
98 ms. Those small differences are within normal run-to-run variation.
No launch fetched a Codex asset before the command ran.

`node tests/browser/codex.mjs URL` exercises the actual pinned release.
With the default desktop, the initial `codex --version` took 31.5 s including
the 157 MB download, integrity check, unpack and save. The maximum observed
dispatch delay over 260 Shift keypresses was 18 ms. Chromium recorded one
61 ms main-thread task during that interval. With `?preinstall=manual`,
the same test took 24.9 s, with a 9 ms maximum over 204 keypresses and no
long tasks. These observations do not guarantee timings on other devices.
After reload with npm blocked, the CLI printed its version in 1.0–1.3 s.
Opening the cached CLI from the dock reached its first screen in 5.7 s.
The following earlier trials measure different work, including a turn.

A larger set of 42 pairs on this Mac gave median first contentful paint
of 272.5 ms before and 292.5 ms after (load event 125 and 127 ms).
The ordering varied with which build ran first. Both made 35 startup
requests. These timings do not establish that paint cost is unchanged.

## Input during first use

Build 1067 prepares Claude's background module pack in a worker. Two local
Chromium runs during a first Codex install recorded peak Shift dispatch
delays of 17 and 24 ms. A production run reached 135 ms. A second run
with heavy swapping reached 1,025 ms. The trace showed some delays before
saving began and a main-thread task of 549 ms in the IndexedDB commit pump.

Build 1068 moves the large IndexedDB copies to the Codex worker. It writes
the same file blocks in batches of at most 8 MiB. The page publishes the
file names and the release marker. An earlier complete cache still works.
Use `node tests/browser/codex.mjs URL --with-claude-pack` against a server
with the production Claude pack to exercise both paths. Check the timing
on the target hardware. OS memory pressure can delay even a page waiting
for the network.

## First response

The live tab was signed out. To measure one real reply, the tab ran Codex and
sent its request to a temporary loopback responder. When the responder was
ready, the Mac independently ran the fixed prompt with its own sign-in. Only
the text of its first assistant message went back to the responder. No tool
requests, prompt context or configuration came from the tab to the Mac.

| Event | Seconds from launching Codex in the tab |
| --- | ---: |
| First sample of the x86 executable | 4.90 |
| Thread started | 14.88 |
| Turn started | 15.35 |
| Request reached the responder | 17.07 |
| Responder sent the Mac's reply | 22.52 |
| First assistant message reached the tab's shell | **22.74** |
| CLI exited | 25.20 |

The Mac portion took 5.40 seconds. This single run includes a second CLI
startup. It cannot establish latency with a direct provider sign-in in the
tab. Timings use completed JSON assistant message events. The first message
may be a progress update before the shell command runs.

## Startup and request costs

Installing `@openai/codex@0.177.4` took 2.77 seconds. Two runs of
`codex --version` took 5.43 and 4.99 seconds. Installation is excluded below.

For the six trials below, an in-tab loopback server answered immediately
with a fixed `hello` Responses API event stream. Each run used a fresh,
temporary Codex home, an empty working directory, ephemeral mode, the
read-only sandbox and no user config. Times are seconds from launch,
measured inside the tab with `performance.now()`.

| Launcher | Turn started | First request | First message | Exit |
| --- | ---: | ---: | ---: | ---: |
| npm 1 | 14.86 | 16.16 | 16.34 | 18.19 |
| Direct 1 | 5.76 | 7.12 | 7.25 | 8.78 |
| npm 2 | 11.17 | 12.24 | 12.38 | 13.82 |
| Direct 2 | 5.00 | 6.18 | 6.29 | 7.72 |
| npm 3 | 10.47 | 11.47 | 11.59 | 13.06 |
| Direct 3 | 5.51 | 6.94 | 7.10 | 9.11 |

The first npm run included syscall profiling. The other five runs sampled
processes every 100 ms. The median first message was **12.38 s through npm**
and **7.10 s directly**. Request-to-message latency was 0.11–0.18 s.
The direct command used the installed executable at
`/usr/local/lib/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex`.
Build 1066 uses that direct path when it finds the npm installation.

Three independent Mac runs using its own sign-in gave first messages at
4.44, 12.11 and 3.37 seconds, and final messages at 9.44, 16.37 and 5.09
seconds. All three ran the shell command. These comparison runs used
`codex exec --json --ephemeral --skip-git-repo-check --sandbox read-only "echo hello"`.

Three setup attempts were excluded. The test listener was on a different
virtual network from the active kernel and Codex retried refused connections.
The corrected listener used the kernel's own loopback network. Temporary
listeners and profiles were removed after testing.
