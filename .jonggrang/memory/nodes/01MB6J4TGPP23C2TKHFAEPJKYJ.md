---
id: 01MB6J4TGPP23C2TKHFAEPJKYJ
kind: fact
title: ci.* and notify.* arrive as unknown events (kind, raw.data); mock.ci() and mock.notify() emit them
about:
- app/src/store/**
- app/src/screens/activity/**
links: []
supersedes: []
by:
  agent: a16
  task: store-delta-fixes-2
  branch: main
created: 2026-12-31T17:25:14Z
---

Shape: {type:'unknown', kind, raw:{kind, project, at_ms, data}}. EVENT_KINDS now includes 'ci' and 'notify'. The demo live clock emits a ci.run success (tick 18), notify.sent (30) and ci.run failure (46).
