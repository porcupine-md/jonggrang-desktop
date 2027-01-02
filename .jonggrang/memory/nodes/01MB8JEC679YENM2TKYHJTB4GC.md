---
id: 01MB8JEC679YENM2TKYHJTB4GC
kind: gotcha
title: store.ts already has paneTimer (the 4 Hz pane poller interval); the pane_list debounce is paneListTimer
about:
- app/src/store/store.ts
links: []
supersedes: []
by:
  agent: a40
  task: perf-store
  branch: main
created: 2027-01-01T12:08:56Z
---

Adding another 'paneTimer' redeclares it. stop() clears both.
