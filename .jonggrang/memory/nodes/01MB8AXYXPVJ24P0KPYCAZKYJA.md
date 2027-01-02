---
id: 01MB8AXYXPVJ24P0KPYCAZKYJA
kind: fact
title: Permission box command for MCP tools is normalized to 'server · tool' by the bridge; the card shows it without $
about:
- bridge/src/screen.rs
- app/src/screens/agent/ApprovalCard.tsx
links: []
supersedes: []
by:
  agent: a38
  task: v5-fix-agent
  branch: main
created: 2027-01-01T09:57:38Z
---

mcp_tool() in screen.rs maps 'jonggrang - task_done(…) (MCP)' and 'jonggrang — Task Done Tool: (MCP)' to 'jonggrang · task_done'. ApprovalCard isMcpCommand/commandLine drop the '$ ' for that shape. Dotted ╌ rules inside a box no longer end the box (box_body).
