---
id: 01MB8Q28SRQDDWRTT5S08110CA
kind: fact
title: Palette 'Switch to <project>' opens the project page only; the project page's Board link scopes the app
about:
- app/src/screens/overlays/entries.ts
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a39
  task: stable-e2e
  branch: main
created: 2027-01-01T13:29:42Z
---

The Sidebar switcher and the Board with item.project call store.setProject; the palette command does not. lastOpened follows setProject. The palette's fuzzy match also searches the path hint.
