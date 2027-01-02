---
id: 01MB5YEHF31QGRHSF80K8QE3AF
kind: module
title: 'src/store: useStore() is the app-wide store (mock when JG_MOCK=1); tests use createStore(new MockBackend())'
about:
- app/src/store/**
- app/src/screens/**
- app/src/shell/**
- app/App.tsx
links: []
supersedes: []
by:
  agent: a6
  task: native-core
  branch: main
created: 2026-12-31T11:41:01Z
---

Screens read signals (conn, board, tasks, agents, reviews, workspaces, tabs, panes, paneText, unread, pending, lastError, canAct) and call actions that reject with readable errors. Pane text: store.watchPane(id) returns an unwatch fn; store.setVisiblePanes(ids) sets 4 Hz polling and clears unread. MockBackend has emit()/reset()/setConn()/setPaneText()/failures for tests; pass fast timings (see store.test.tsx FAST).
