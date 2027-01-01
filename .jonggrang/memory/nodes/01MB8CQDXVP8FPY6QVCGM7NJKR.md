---
id: 01MB8CQDXVP8FPY6QVCGM7NJKR
kind: gotcha
title: SDK 0.51 auto-fills project on pane_* calls; pane_list must stay unscoped
about:
- bridge/src/remote.rs
- app/ext/jonggrang-native/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-051-sessions
  branch: main
created: 2027-01-01T10:29:01Z
---

Remote::run fills project via project_slot, and 0.51 added it to pane_read/send/keys/list/etc. pane_list with project lists only that session, and with all_sessions it is refused, so Remote::pane_list and panes() run unscoped. A bare pane id plus project means the pane in the project's session, and a qualified id ignores project. 0.50 hosts ignore unknown args.
