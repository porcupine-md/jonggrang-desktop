---
id: 01MB8N04YC9FQAW14FNC6VCYRM
kind: decision
title: Project sweep (refreshProjectTeams) reads one project at a time on purpose
about:
- app/src/store/store.ts
links: []
supersedes: []
by:
  agent: a40
  task: perf-store
  branch: main
created: 2027-01-01T12:53:35Z
---

The stdio host is serial: a wider sweep is no faster in total, and the open project's team_status waits behind every sweep call already sent. 2 at a time measured Open → board up to 1.0 s (2 × 470 ms); one at a time ≤0.55 s. store.perf.test.tsx asserts <1 s.
