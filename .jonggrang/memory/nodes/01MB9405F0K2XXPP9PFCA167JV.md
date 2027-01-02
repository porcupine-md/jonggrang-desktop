---
id: 01MB9405F0K2XXPP9PFCA167JV
kind: decision
title: 'App toasts: ''finished'' only after the agent was seen working; desktop stack at the bottom left'
about:
- app/src/shell/Toasts.tsx
- app/src/shell/*.test.tsx
- app/src/shell/shell.entry.tsx
links: []
supersedes: []
by:
  agent: a35
  task: bb-shell
  branch: main
created: 2027-01-01T17:15:44Z
---

Toasts.tsx keeps a 'worked since last finish' set, so needs-you → done (Trust all) and idle → done don't toast. Tests must press hook-work-w2 before hook-done-w2 to get a finished toast. Toasts moved from top right (covered column headers and the inspector) to bottom left, above the sidebar footer (TOAST_BOTTOM); error toasts stay bottom right.
