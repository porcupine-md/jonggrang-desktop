---
id: 01MB8GV5CGNN55KT9W1NR2TPDQ
kind: convention
title: Palette entries are an untracked snapshot refreshed by a 1 s tick; don't read store signals reactively in GoToAnything
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a42
  task: perf-palette
  branch: main
created: 2027-01-01T11:40:58Z
---

GoToAnything builds `all` with untracked(paletteEntries) inside a computed keyed on a 1 s tick, with sameRows as equals. Anything new in paletteEntries appears within 1 s; tests must waitUntil, not expect the change at once. The 'N more' row (id MORE_ID) is disabled and in no entry list, so select() ignores it.
