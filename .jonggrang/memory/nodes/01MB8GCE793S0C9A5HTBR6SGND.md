---
id: 01MB8GCE793S0C9A5HTBR6SGND
kind: gotcha
title: 'GTK: a View''s onPress around the native Terminal never fires on a real host'
about:
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a39
  task: terminal-tty
  branch: main
created: 2027-01-01T11:32:55Z
---

The Terminal widget takes the click (nsh test fires it anyway). Focus mode therefore starts on the first real keystroke in the framed view (AgentView typed()).
