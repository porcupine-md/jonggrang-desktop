---
id: 01MB8R0PXNC28BFKH0D01T5WMX
kind: fact
title: '0.52 real host: event → bridge p50 23 / p90 139 ms over push; the 575 ms cadence is gone, also for events_wait'
about:
- app/src/store/**
- design/v6-PERF.md
links: []
supersedes: []
by:
  agent: a39
  task: t8
  branch: main
created: 2027-01-01T13:46:19Z
---

Measured 2027-01-01 over local stdio (40 push samples, 20 long-poll samples: p50 40 / p90 146). The app part stays 55 ms because of teamDebounceMs (50) + team_status, so delta-less events are p90 ≈195 ms. store.perf.test.tsx's mock still models the 0.51 575 ms grid; only its app part is meaningful on 0.52.
