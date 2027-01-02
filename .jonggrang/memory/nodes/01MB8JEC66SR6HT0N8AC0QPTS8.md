---
id: 01MB8JEC66SR6HT0N8AC0QPTS8
kind: decision
title: refreshAll does not await the every-project sweep; refreshProjectTeams is throttled per connection and 2 at a time
about:
- app/src/store/store.ts
- app/src/screens/firstrun/**
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a40
  task: perf-store
  branch: main
created: 2027-01-01T12:08:56Z
---

refreshAll awaits the open project's snapshot, runs afterSnapshot, then starts refreshProjectTeams() unforced. A new connection (gen) always sweeps. A forced call while a sweep runs joins it. Do not chain the sweep into the snapshot again: its teamStatusOf calls queue the board's calls on the serial host (v6-PERF C5).
