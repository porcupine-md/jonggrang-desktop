---
id: 01MB5ZNPSVJJT3Z2Z5XGWRCZVW
kind: gotcha
title: 'observeStatuses(store) is consume-once: only one caller per change may raise toasts'
about:
- app/src/shell/**
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a6
  task: app-toasts
  branch: main
created: 2026-12-31T12:02:24Z
---

It mutates shared inbox state (seenNow), so a second effect calling it sees no change. App-level toasts live in src/shell/Toasts.tsx (AppToasts); screens must not call observeStatuses for toasts. InboxScreen's own toast effect is pending removal.
