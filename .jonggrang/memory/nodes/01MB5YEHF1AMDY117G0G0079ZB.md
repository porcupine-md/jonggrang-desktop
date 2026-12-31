---
id: 01MB5YEHF1AMDY117G0G0079ZB
kind: gotcha
title: jonggrang-native runs bridge work on its own tokio runtime; never call jg_bridge directly from an NSH async fn
about:
- app/ext/jonggrang-native/**
links: []
supersedes: []
by:
  agent: a6
  task: native-core
  branch: main
created: 2026-12-31T11:41:01Z
---

NSH's async executor is not guaranteed to be tokio, and Connection::spawn / Remote::subscribe call tokio::spawn. lib.rs owns a 2-worker runtime (rt()) and every async fn goes through on_rt()/json_call(), and connect() enters rt() before Connection::spawn. Add new calls the same way.
