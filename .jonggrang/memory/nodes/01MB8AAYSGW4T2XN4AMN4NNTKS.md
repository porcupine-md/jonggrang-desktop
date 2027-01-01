---
id: 01MB8AAYSGW4T2XN4AMN4NNTKS
kind: gotcha
title: 0.50 host answer_keys drop Claude's last row; key 3 may be 'Yes, switch to auto mode', never assume 3 = No
about:
- app/src/store/agentModel.ts
- app/src/screens/agent/ApprovalCard.tsx
links: []
supersedes: []
by:
  agent: a38
  task: v5-realhost-check
  branch: main
created: 2027-01-01T09:47:15Z
---

Claude Code's Bash prompt has 4 rows (Yes / don't ask again / switch to auto mode / No); the host sends answer_keys 1 2 3 and text 'Claude needs your permission'. MCP prompts have 3 rows (3 = No). needsInputOfHost takes the parsed screen's keys when they cover the host's; unparsed digit prompts get an Escape 'No (esc)' only.
