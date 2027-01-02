---
id: 01MBA75HPZB36WE012V8FXWZEY
kind: fact
title: 'Agent panes show no "Load earlier output": their history is the Conversation'
about:
- app/src/screens/panes/LivePane.tsx
- app/src/screens/panes/AgentView.tsx
links: []
supersedes: []
by:
  agent: a35
  task: no-lines-read
  branch: main
created: 2027-01-02T03:30:21Z
---

LivePane and AgentView show a disabled "Earlier output: see Conversation" entry (id older-note) on agent panes. A full-screen harness keeps no history in candi's scrollback. Shells keep the paged ANSI read.
