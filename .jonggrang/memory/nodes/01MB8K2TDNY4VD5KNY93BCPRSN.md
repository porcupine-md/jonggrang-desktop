---
id: 01MB8K2TDNY4VD5KNY93BCPRSN
kind: convention
title: 'Headless host-call measurement: conversation.perf.entry.tsx serial mock'
about:
- app/src/screens/panes/**
- design/v6-PERF.md
links: []
supersedes: []
by:
  agent: a39
  task: perf-agent-model
  branch: main
created: 2027-01-01T12:20:06Z
---

conversation.perf.entry.tsx patches MockBackend's private call() to serve calls one at a time (15 ms each, like stdio) and delays nextEvents to >=575 ms (the real events_wait cadence; the plain mock answers every event at once, ~10 polls/s). It reports calls/s with and without nextEvents, agent-pane reads and streamCount, host busy %, and the wait a random click would see. Reuse it for call-rate targets; measure a parent commit by extracting `git archive <rev> app/src` into a temp dir inside app/ (needs an assets symlink) since a tree outside app/ triggers a native rebuild.
