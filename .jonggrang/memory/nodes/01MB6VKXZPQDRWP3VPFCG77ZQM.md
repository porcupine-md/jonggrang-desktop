---
id: 01MB6VKXZPQDRWP3VPFCG77ZQM
kind: gotcha
title: 'Showing an agent''s pane (AgentScreen) marks it seen: the Inbox''s selected row never shows an unread dot'
about:
- app/src/screens/inbox/**
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a21
  task: v3-inbox
  branch: main
created: 2026-12-31T20:10:46Z
---

The desktop Inbox shows the selected (default: first agent) row's pane at the right, which marks it seen. Tests checking an unread dot must first select a different row. AgentView reads props.item once, so the Inbox remounts AgentScreen per selection via <Each of={[key]}>.
