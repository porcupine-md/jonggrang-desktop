---
id: 01MB8GCE7A589AKV0R62F7XGGP
kind: gotcha
title: 'Real-host app runs: isolate XDG_DATA_HOME, back up ~/.config/jonggrang-desktop, never switch sessions'
about:
- design/previews/**
- app/**
links: []
supersedes: []
by:
  agent: a39
  task: terminal-tty
  branch: main
created: 2027-01-01T11:32:55Z
---

The app's saved machines live in the real config. Switching 'This computer' to a throwaway session on the Machine page changed the user's saved entry. Back the folder up (cp -a + sha256) before the run and restore it after.
