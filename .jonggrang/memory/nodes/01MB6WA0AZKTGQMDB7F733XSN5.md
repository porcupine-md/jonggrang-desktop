---
id: 01MB6WA0AZKTGQMDB7F733XSN5
kind: gotcha
title: 'Mock app: the Ctrl+K palette stays open across a resize to phone width and shows an empty list there'
about:
- design/previews/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a19
  task: v3-screenshot-check-3
  branch: main
created: 2026-12-31T20:22:49Z
---

Press Escape (and click inside the palette first) before resizing with xdotool, or every phone capture shows the empty palette. On phone, the Machines pill returns to the last pushed screen (the agent screen); tap ‹ to get back to the list.
