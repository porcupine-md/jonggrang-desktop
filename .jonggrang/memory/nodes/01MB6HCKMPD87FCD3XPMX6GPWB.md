---
id: 01MB6HCKMPD87FCD3XPMX6GPWB
kind: convention
title: Native 0.48 streams are id registries polled from TS; backend wraps them as callbacks returning stop()
about:
- app/ext/jonggrang-native/**
- app/src/store/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a12
  task: native-api-0-48
  branch: main
created: 2026-12-31T17:12:00Z
---

pane_watch(pane)->id, pane_next(id,timeout)->JSON array of {type:snapshot|data|resize|exit|lagged|end|error}; pair_begin(json)->id, pair_poll(id,seen), pair_cancel. Backend.paneStream(pane,onEvent) and pairWithProgress(how,onStep)->{done,cancel} hide the loop. Use store.streamPane / store.pairWithProgress in UI.
