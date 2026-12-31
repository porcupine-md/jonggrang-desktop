---
id: 01MB5ZGV9JKZXZJ9Z1990E4MM7
kind: module
title: app/src/screens/inbox exports inboxRows/inboxCounts/observeStatuses for badges and app-wide toasts
about:
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a6
  task: screen-inbox-v2
  branch: main
created: 2026-12-31T11:59:45Z
---

inboxCounts(store) -> {needs, done(unread), working, approval}. observeStatuses(store) returns agents newly needs-you/done (first snapshot is not a change). Pins/forced-unread live in inboxState(store) (WeakMap).
