tabkernel's Linux (docs/TABKERNEL.md) is unkernel 0.3.0-261130-3ef745b
(https://github.com/pithings/unkernel), served unmodified:

  - its JavaScript SDK (MIT, LICENSE-MIT) is part of this site's code;
  - its kernel file (unkernel.wasm: Linux 7.3.4 with unkernel's patches and its
    arm64 emulator, GPL-2.0; Alpine's static busybox, GPL-2.0) is sent to your
    browser as it is published in the npm package `unkernel`;
  - the Debian image it boots (debian.erofs) is the release's own, fetched from
    https://github.com/pithings/unkernel/releases/tag/v0.3.0-261130-3ef745b and
    checked against its distros.json; its packages keep their own licenses.

The complete corresponding source of the kernel file is unkernel's repository at
that release: https://github.com/pithings/unkernel/tree/3ef745b (./setup.sh
rebuilds the kernel file from it). LICENSE is the GPL-2.0 text and
THIRD-PARTY.md lists the other components and their notices, as unkernel
ships them.
