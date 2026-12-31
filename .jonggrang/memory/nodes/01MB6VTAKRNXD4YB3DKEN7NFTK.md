---
id: 01MB6VTAKRNXD4YB3DKEN7NFTK
kind: gotcha
title: 'team_status last_seen is Unix seconds, not ms; convert with v < 1e12 ? v*1000 : v'
about:
- app/src/shell/**
- app/src/screens/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a19
  task: v3-shell
  branch: main
created: 2026-12-31T20:14:16Z
---

jonggrang2 jg-cli sets last_seen from style::now() (as_secs). Treating it as ms shows ages of ~20000d. Helpers: screens/machines/rows.ts epochMs, shell/status.ts lastSeenMs. The mock store has no last_seen, so screen tests do not catch this; unit-test with a seconds value.
