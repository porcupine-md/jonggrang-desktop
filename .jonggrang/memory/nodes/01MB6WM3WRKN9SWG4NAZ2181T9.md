---
id: 01MB6WM3WRKN9SWG4NAZ2181T9
kind: convention
title: 'Phone tab roots: ShellApi.openSettings is set only for the root that draws its own gear (Machines)'
about:
- app/src/shell/Mobile.tsx
- app/src/screens/types.ts
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a17
  task: v3fix-machines
  branch: main
created: 2026-12-31T20:28:21Z
---

MobileShell passes {...shell, openSettings} to index-0 pages and skips its own top-right gear row for the machines root (ownsSettings in shell/Mobile.tsx). A new tab root that wants the gear beside its title should be added to ownsSettings and render a RoundButton calling shell.openSettings.
