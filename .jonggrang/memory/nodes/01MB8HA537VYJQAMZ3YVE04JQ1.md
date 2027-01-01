---
id: 01MB8HA537VYJQAMZ3YVE04JQ1
kind: gotcha
title: 'Test entries must not import another *.entry.tsx: importing it runs its mount too'
about:
- app/src/**/*.entry.tsx
links: []
supersedes: []
by:
  agent: a39
  task: v6-never-silent
  branch: main
created: 2027-01-01T11:49:09Z
---

board.planning.entry.tsx importing NUMBERED from board.trust.entry.tsx mounted a second board, and the screen stuck on 'Connect to a machine'. Copy the constant instead.
