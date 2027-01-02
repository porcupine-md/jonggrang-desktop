---
id: 01MB5XQK3E6SBZGMK6X13RVQV3
kind: gotcha
title: '`nsh run` needs a display: use `GDK_BACKEND=x11 xvfb-run -a nsh run` on headless machines'
about:
- app/**
links: []
supersedes: []
by:
  agent: a5
  task: nsh-scaffold
  branch: main
created: 2026-12-31T11:28:29Z
---

Without a display the GTK host builds, then exits 1 with 'Failed to open display'. Under xvfb it prints 'Linux (<host>) connected, build 1'.
