---
id: 01MB5ZR66M0W06JCMYVPMHHDX2
kind: convention
title: Only the shell (shell/Toasts.tsx) may call observeStatuses; screens must not
about:
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a7
  task: inbox-toast-dedupe
  branch: main
created: 2026-12-31T12:03:46Z
---

observeStatuses(store) consumes status changes: each change goes to the first caller only. A second caller (e.g. a screen) silently steals toasts from the shell. Screens read derived state (inboxCounts, inboxRows) instead.
