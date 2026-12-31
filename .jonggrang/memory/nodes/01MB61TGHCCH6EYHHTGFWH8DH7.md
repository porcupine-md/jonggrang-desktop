---
id: 01MB61TGHCCH6EYHHTGFWH8DH7
kind: fact
title: 'setColorScheme("system") follows the OS again even when nsh.json pins "appearance": "dark"'
about:
- app/nsh.json
- app/src/settings/**
- app/App.tsx
links: []
supersedes: []
by:
  agent: a5
  task: theme-dark
  branch: main
created: 2026-12-31T12:39:59Z
---

nsh.json "appearance" only sets the starting scheme, so the first frame is dark with no light flash. A later setColorScheme call overrides it, including "system", which follows the OS again. App.test.tsx checks this: open with storage {"jonggrang.theme":"system"} under a light colorScheme and the shell turns light.
