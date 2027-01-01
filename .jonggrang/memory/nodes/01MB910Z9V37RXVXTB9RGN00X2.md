---
id: 01MB910Z9V37RXVXTB9RGN00X2
kind: convention
title: 'store.perf.test C2 has two event profiles: serialHost(''0.51'') grid vs ''0.52-push'''
about:
- app/src/store/store.perf.test.tsx
- design/v6-PERF.md
links: []
supersedes: []
by:
  agent: a35
  task: latency-052
  branch: main
created: 2027-01-01T16:23:45Z
---

The 0.52-push profile delivers batches when emitted and asserts HOST_P90_052_MS (139, the real-host p90 from v6-PERF §4) + the app's p90 < 150. Re-measure the host part with the real-host probe if the host changes, and update the constant.
