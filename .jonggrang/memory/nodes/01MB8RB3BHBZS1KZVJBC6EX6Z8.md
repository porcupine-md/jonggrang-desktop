---
id: 01MB8RB3BHBZS1KZVJBC6EX6Z8
kind: convention
title: 'Soak diagnostics: Storage key jonggrang.diag=<seconds> makes the app log [jg-diag] JSON lines'
about:
- app/src/store/**
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a40
  task: stable-robustness
  branch: main
created: 2027-01-01T13:52:00Z
---

Write {"jonggrang.diag":"60"} into $XDG_DATA_HOME/dev.jonggrang.app/storage.json before launch. Lines: tick (callsPerSec, calls by method, lag max/p95, memory, sizes from store.diagSizes()), conn, toast, background. The app process is the parent of its `jonggrang mcp --operator` child (not the biggest process under nsh run).
