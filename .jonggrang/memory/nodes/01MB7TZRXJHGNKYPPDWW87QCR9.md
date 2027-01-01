---
id: 01MB7TZRXJHGNKYPPDWW87QCR9
kind: gotcha
title: store.prompt queues for an agent waiting on a prompt box (needs-you), not only a working one
about:
- app/src/screens/agent/**
- app/src/screens/panes/*.test.tsx
links: []
supersedes: []
by:
  agent: a31
  task: v4-agent-workspace
  branch: main
created: 2027-01-01T05:19:00Z
---

Tests that expect agentPrompt for worker-1 in MockBackend.v4 (it shows a permission box) see a queued chip instead. Assert on id:queued-text, or use an idle agent (lead).
