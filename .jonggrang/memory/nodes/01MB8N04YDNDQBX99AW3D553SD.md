---
id: 01MB8N04YDNDQBX99AW3D553SD
kind: convention
title: 'store.perf.test.tsx: serial 0.51 host mock with profile costs for timing store latency'
about:
- app/src/store/**
links: []
supersedes: []
by:
  agent: a40
  task: perf-store
  branch: main
created: 2027-01-01T12:53:35Z
---

serialHost() overrides MockBackend's private call with a FIFO chain and per-method costs (teamStatusOf 470, panes 160, …) and makes nextEvents answer on a 575 ms grid off the chain. Reuse it for store timing targets; assert with margins or fixed bounds, not p50 of random-phase samples (flaky).
