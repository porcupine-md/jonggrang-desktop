---
id: 01MB8JEC6547KF25G5K2GDNFF6
kind: decision
title: 'Store: pane events re-read pane_list via schedulePanes() (trailing, paneRefreshMs 500 ms), never refreshPanes() directly'
about:
- app/src/store/store.ts
- app/src/store/store.test.tsx
links: []
supersedes: []
by:
  agent: a40
  task: perf-store
  branch: main
created: 2027-01-01T12:08:56Z
---

On a 0.51 host pane_list is all_sessions (≈160 ms, 74 KB on a busy machine) and blocks the serial stdio child. pane.process is patched from raw {state,pid,name,cmdline} (exited → process null); pane.closed drops the pane at once. Tests should set paneRefreshMs small (store.test FAST uses 10).
