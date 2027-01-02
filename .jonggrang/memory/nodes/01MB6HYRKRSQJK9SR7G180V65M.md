---
id: 01MB6HYRKRSQJK9SR7G180V65M
kind: decision
title: 'Stream rendering: VtScreen at host size, TerminalRenderer writes flowing lines; never pipe raw host bytes in'
about:
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a13
  task: pane-ansi-stream
  branch: main
created: 2026-12-31T17:21:55Z
---

The Terminal's rows differ from the host's, so absolute cursor moves would land wrong. The renderer patches in place only when the first changed line is on the Terminal's visible rows and the Terminal is at least host-cols wide; otherwise reset + full write.
