---
id: 01MB8Q28SQFYQRBPZD870VVWBY
kind: gotcha
title: nsh Storage lives in storage.json plus storage.log; the log is folded into the json on quit
about:
- scripts/e2e-real/**
- app/src/shell/lastOpened.ts
links: []
supersedes: []
by:
  agent: a39
  task: stable-e2e
  branch: main
created: 2027-01-01T13:29:42Z
---

To read an app key from outside (e.g. jonggrang.lastOpened in XDG_DATA_HOME/dev.jonggrang.app/), read storage.json and then replay storage.log's lines ([op,key,value]). After a relaunch the log alone may be empty.
