---
id: 01MBA75HPYKQDWRQHJVDS0YCH7
kind: gotcha
title: 'Remote::panes() lists every candi session in scope (the user''s real teams): real-host scripts must use pane_list(None)'
about:
- bridge/tests/**
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a35
  task: no-lines-read
  branch: main
created: 2027-01-02T03:30:21Z
---

panes() uses pane_list {all_sessions:true}, so a test driver connected to a throwaway session still sees the user's real sessions (jonggrang2, ign ...). Reads or streams against those touch real agents. It also hit the 8-streams-per-connection cap. Filter to the operator's own session (pane_list(None), bare ids).
