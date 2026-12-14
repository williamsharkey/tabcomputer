# Working on tabcomputer

[AGENTS.md](AGENTS.md) is the source of truth. Read its branch, build and
convention rules and the sections for the code you touch. List the headings
with `grep '^## ' AGENTS.md`. The [docs index](docs/README.md) links to the
subsystem guides.

| Task | Sections in AGENTS.md |
|---|---|
| Find code | Architecture map, Profiles and internal names |
| Add commands or runtimes | Commands, WASM Processes, Node Processes Share The Page |
| Work on coding agents | Agent Context Inside The Tab, Claude Code In tabcomputer, Developing tabcomputer From Inside tabcomputer |
| Install software | Packages, Debian Mode, Languages And Toolchains |
| Change the UI | Desktop, Terminals And Signals, Linux GUI Apps |
| Test and ship | Build and test, Branches and integration, Git And GitHub, Performance, Deploy, Isolation |

Check Gotchas for known constraints. Keep instructions in AGENTS.md so this
file remains an index.
