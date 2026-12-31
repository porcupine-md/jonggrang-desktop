---
id: 01MB77NVR6BMD0SBYB1H21WK56
kind: gotcha
title: nsh linux-linker component makes every Rust link use -fuse-ld=<abs path>; gcc<15 rejects it, use clang as linker
about:
- .github/**
- app/nsh.json
links: []
supersedes: []
by:
  agent: a23
  task: ci-fix-linux
  branch: main
created: 2026-12-31T23:41:32Z
---

Once `nsh component add linux-linker` is installed (CI setup-nsh does it), nsh adds `-C link-arg=-fuse-ld=<nsh>/runtime/linux/nsh-linux-app.link/linker/bin/ld.lld` to ALL its cargo builds (check/test/package, build scripts included). gcc 13 (ubuntu-24.04) fails: 'unrecognized command-line option -fuse-ld=/…'. Local dev boxes without the component (or with gcc 15) don't see it. Fix: CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=clang (+CC/CXX clang). Verified in docker ubuntu:24.04.
