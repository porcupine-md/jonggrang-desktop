---
id: 01MB90GH8DJHEZBWZ2AWY5RAQG
kind: gotcha
title: 'Palette "Switch to" lands on the Board: e2e clicks at the old Board link (1118,24) now hit the Mine filter'
about:
- scripts/e2e-real/**
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a39
  task: stable-fix-2
  branch: main
created: 2027-01-01T16:14:47Z
---

Since stable-fix-2, Switch to goes through the switcher's path and opens the other project's Board. scripts/e2e-real f11 still clicks (1118,24), its old 'Board' link, which is now the Board toolbar's Mine toggle, so the other project is left filtered to Mine. Drop the click and check lastOpened right after Return.
