---
id: 01MB95MTNMCNHZYZV197K1DZRC
kind: fact
title: '0.53 bridge calls: host_ping, pane_open_shell/write/resize/close, Event::Project (tag ''project'')'
about:
- app/src/store/**
- app/src/screens/panes/**
- bridge/src/terminal.rs
links: []
supersedes: []
by:
  agent: a35
  task: sdk-053
  branch: main
created: 2027-01-01T17:44:30Z
---

Native: ping() -> {rtt_ms, server_time_ms, version, via}; pane_open_shell(cwd, command, tab) -> {qualified_id…}; pane_write(pane, data); pane_resize(pane, cols, rows), which only works on owned panes. Detect them with agent_features().shell/.ping/.v053. On a 0.52 host they reject with 'unsupported:'. Store/screens are not wired yet.
