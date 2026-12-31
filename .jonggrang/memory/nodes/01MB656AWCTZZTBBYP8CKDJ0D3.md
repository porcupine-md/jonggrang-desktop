---
id: 01MB656AWCTZZTBBYP8CKDJ0D3
kind: convention
title: 'Agent status on any surface: resolveAgentStatus(pane?.agent?.status, agent.status) from src/ui'
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a11
  task: inbox-preview-status
  branch: main
created: 2026-12-31T13:38:52Z
---

Never use agentStatus(pane?.agent?.status ?? a.status): pane program status and team_status disagree on real hosts (done vs idle). resolveAgentStatus picks by RESOLVE_PRIORITY needs-you/blocked/error > working > done > idle > unknown, pane wins ties, team 'stopped' always reads idle (mock stop leaves pane 'working'). machines agentStatusOf(team, pane) wraps it keeping empty→idle.
