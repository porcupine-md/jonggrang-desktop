---
id: 01MB7RZP7JCG61985SSGZ8ES3A
kind: decision
title: First-run screen is FirstRun in screens/firstrun; the shell must mount it (desktop, no project open)
about:
- app/src/screens/firstrun/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-first-run
  branch: main
created: 2027-01-01T04:44:00Z
---

FirstRun {store, shell, onOpen?, runInTerminal?, recentProjects?}. Default Open app = store.setProject(p) + shell.open({kind:'project'}, 'pin'). Run in terminal is hidden without runInTerminal (no native terminal/exec call). Tests live in screens/machines/firstrun.test.tsx because the gate only runs src/screens/machines.
