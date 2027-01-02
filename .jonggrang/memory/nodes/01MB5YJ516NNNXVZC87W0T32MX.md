---
id: 01MB5YJ516NNNXVZC87W0T32MX
kind: gotcha
title: 'Connection::watch_state() clones are already ''changed'': mark_unchanged before awaiting'
about:
- app/ext/jonggrang-native/**
- bridge/src/conn.rs
links: []
supersedes: []
by:
  agent: a6
  task: native-core
  branch: main
created: 2026-12-31T11:42:59Z
---

jg-bridge's Connection stores a watch::Receiver and reads it with borrow(), which never marks it seen. A clone inherits that seen version, so rx.changed() resolves at once after the first state change, and a long-poll built on it busy-loops. Call rx.mark_unchanged() (or borrow_and_update) first, and compare against the caller's last state after each wake.
