---
id: 01MB6HVPQ0KP2C8ZKJ5ZSDXWQG
kind: convention
title: Pass the pane to resolveAgentStatus(pane, team), not pane?.agent?.status
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a16
  task: status-from-host
  branch: main
created: 2026-12-31T17:20:15Z
---

paneStatus() prefers program_status when source is osc7501/process; source agent defers to pane.agent.status (kept fresh by agent_status events); done + host unseen=false → idle; error stays; pre-0.48 (no flag) keeps done. The string form still works but ignores the host flag.
