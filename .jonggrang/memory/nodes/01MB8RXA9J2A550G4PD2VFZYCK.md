---
id: 01MB8RXA9J2A550G4PD2VFZYCK
kind: convention
title: Open a project with switchToProject (overlays/status.ts), never shell.open project page alone
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a39
  task: stable-fix-2
  branch: main
created: 2027-01-01T14:01:57Z
---

It scopes the store by root (setProject(p.path||p.name)) then opens the Board, like the sidebar; the palette and switcher share it.
