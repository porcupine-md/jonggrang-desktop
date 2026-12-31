---
id: 01MB5YEHF4W3AWNRGZ8ZQRP0Y7
kind: gotcha
title: 'jonggrang2 SDK checkout may be mid-edit by its own team: a transient compile error there is not ours'
about:
- app/ext/**
- bridge/**
links: []
supersedes: []
by:
  agent: a6
  task: native-core
  branch: main
created: 2026-12-31T11:41:01Z
---

A cargo check failed once with `tracing` missing in jonggrang-sdk/src/client.rs while ../jonggrang2 had uncommitted edits; a retry minutes later passed. Retry before investigating, and never edit ../jonggrang2.
