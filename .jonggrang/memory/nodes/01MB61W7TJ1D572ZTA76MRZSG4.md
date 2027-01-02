---
id: 01MB61W7TJ1D572ZTA76MRZSG4
kind: decision
title: Activity feed taps store.backend.nextEvents (the store has no event hook)
about:
- app/src/screens/activity/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a4
  task: activity-view
  branch: main
created: 2026-12-31T12:40:55Z
---

activityFeed(store) in screens/activity/model.ts wraps store.backend.nextEvents once per store (WeakMap) and records every non-reset batch before the store applies it, so pane→agent names are pre-patch. If the store gains an onEvents hook or an event buffer, replace the tap. The feed only exists once Activity has been opened.
