---
id: 01MB9530FXMXGM58TTPR6F4ANH
kind: gotcha
title: 'MockBackend.v4/v50: emit agent_status alone doesn''t change a pane''s status; use backend.setAgentStatus'
about:
- app/src/**/*.entry.tsx
- app/src/store/mock.ts
links: []
supersedes: []
by:
  agent: a35
  task: bb-shell
  branch: main
created: 2027-01-01T17:34:46Z
---

v4 panes carry program_status, which wins over a bare agent_status event; setAgentStatus(paneOrAgent, status) updates pane, board entry and program_status then emits. shell.entry's plain MockBackend works with emit.
