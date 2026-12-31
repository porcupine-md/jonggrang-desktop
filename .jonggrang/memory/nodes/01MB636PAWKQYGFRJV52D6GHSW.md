---
id: 01MB636PAWKQYGFRJV52D6GHSW
kind: convention
title: Follow store events with store.onEvents(fn), never by wrapping store.backend.nextEvents
about:
- app/src/store/**
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a3
  task: activity-events-hook-2
  branch: main
created: 2026-12-31T13:04:07Z
---

onEvents(fn,{replay}) calls fn(events, receivedAt) for every non-reset batch BEFORE the store applies it (panes still show the old status). By default it first replays the ring buffer (store.recentEvents(), size StoreOptions.eventBuffer, cleared on disconnect). Use receivedAt as the event time, so replayed rows keep their original time. A throwing listener goes to lastError and does not stop the loop. store.applyEvents does not notify listeners.
