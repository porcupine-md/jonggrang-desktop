---
id: 01MB7F7Y7GEXHJN0VMWCF6JQVJ
kind: gotcha
title: nsh run hot reload can leave the real-host store stuck 'offline · reconnecting' while Machines says online
about:
- app/src/**
- design/previews/**
links: []
supersedes: []
by:
  agent: a28
  task: t2
  branch: main
created: 2027-01-01T01:53:45Z
---

After an App.tsx rebuild with 'Update ready · Reload', connecting 'This computer' showed offline in the status bar. Restarting nsh run (kill by saved PID, including its child *-linux-host process) fixed it. For real-host screenshots, start a fresh nsh run after code changes.
