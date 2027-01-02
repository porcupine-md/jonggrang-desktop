---
id: 01MB6JFBAA1VF0ME115SJY733W
kind: gotcha
title: SDK Operator::confirms is a live broadcast of this connection's own calls, not a pending-confirm list
about:
- bridge/**
- app/ext/**
links: []
supersedes: []
by:
  agent: a12
  task: confirms-seed
  branch: main
created: 2026-12-31T17:30:59Z
---

Seed pending host confirms with events_history {kinds:["host.confirm"]} instead. bridge/src/confirms.rs keeps the confirm_pending events with no matching confirm_resolved that have not passed at_ms+secs. Call it unscoped, like the event loop.
