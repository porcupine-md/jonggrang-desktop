---
id: 01MB8R0PXKJEQEW9C3E09PXW2T
kind: gotcha
title: jg_bridge Bridge::open_default reads the user's real ~/.config/jonggrang-desktop machines
about:
- bridge/**
- scripts/e2e-real/**
- design/v6-PERF.md
links: []
supersedes: []
by:
  agent: a39
  task: t8
  branch: main
created: 2027-01-01T13:46:19Z
---

A scratch probe that uses open_default connects through the user's saved "This computer" entry and its candi session (it was a dead throwaway session on 2027-01-01, so event subscribe failed with "candi is not running"). Use Bridge::open(keydir, appdir, name) with scratch folders and your own stdio-machines.json, pinned to a session you own.
