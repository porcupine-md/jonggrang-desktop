---
id: 01MB8FD481WZ6A2RB92JC0Y3JW
kind: decision
title: Focus mode binds Esc over the app; the controller's send() reads Esc Esc (<350 ms) as leave
about:
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a39
  task: terminal-tty
  branch: main
created: 2027-01-01T11:15:49Z
---

keyboard Escape did not reach the Terminal's onData after re-entering focus via a press on pane-frame (the shell/app took it). focusBindings includes escape→esc and c.keys() goes through send(), so Esc-Esc detection and ordering hold for bound keys too.
