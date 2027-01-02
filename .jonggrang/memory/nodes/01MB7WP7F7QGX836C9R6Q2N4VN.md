---
id: 01MB7WP7F7QGX836C9R6Q2N4VN
kind: gotcha
title: 'Shell must not mount FirstRun before the relaunch decision: FirstRun auto-dials This computer on mount'
about:
- app/src/shell/Shell.tsx
- app/src/screens/firstrun/**
links: []
supersedes: []
by:
  agent: a30
  task: v4-firstrun-polish
  branch: main
created: 2027-01-01T05:48:44Z
---

Shell keeps a `booting` signal until loadLastOpened() resolves, then shows the Connecting splash (relaunching) or FirstRun. Mounting FirstRun early makes its local-tile effect call connectMachine(local), which replaces the relaunch connection. Pass initialMachine so FirstRun takes the machine already dialled without dialling it again.
