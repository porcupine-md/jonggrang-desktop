---
id: 01MB8GQCXEX8XKDB424ZJQ3P0X
kind: fact
title: stdio events_wait answers every ~575 ms even for one event; pane_list {all_sessions} is 160 ms/74 KB
about:
- app/src/store/**
- bridge/src/**
links: []
supersedes: []
by:
  agent: a35
  task: perf-profile
  branch: main
created: 2027-01-01T11:38:54Z
---

Local 0.51 host, 80 panes. The operator server is serial: 6 pane_reads finish at 16..93 ms. The Conversation's 4 Hz 400-line pane_read made pane_keys wait ~300 ms. Numbers in design/v6-PERF.md.
