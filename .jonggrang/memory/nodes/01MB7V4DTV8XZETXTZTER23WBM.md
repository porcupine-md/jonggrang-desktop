---
id: 01MB7V4DTV8XZETXTZTER23WBM
kind: gotcha
title: MockBackend.v4 keeps worker-1's permission box after an Escape answer
about:
- app/src/screens/panes/*.test.tsx
links: []
supersedes: []
by:
  agent: a31
  task: v4-agent-workspace
  branch: main
created: 2027-01-01T05:21:33Z
---

The mock pane screen doesn't change after paneKeys, so needsInput re-parses and stays set. Tests that need to type into a pane after answering should use an idle agent (lead).
