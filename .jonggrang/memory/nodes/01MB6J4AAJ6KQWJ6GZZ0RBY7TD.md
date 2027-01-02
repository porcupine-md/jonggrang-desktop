---
id: 01MB6J4AAJ6KQWJ6GZZ0RBY7TD
kind: convention
title: Always pass the pane object to resolveAgentStatus / agentStatusOf, never pane.agent.status
about:
- app/src/shell/**
- app/src/screens/**
- app/src/ui/tokens.ts
links: []
supersedes: []
by:
  agent: a12
  task: status-callers-pane
  branch: main
created: 2026-12-31T17:24:57Z
---

Passing only the agent status string skips the host's program_status (OSC 7501/process) and the unseen flag, so done-but-seen reads done instead of idle. shell.test.tsx has a cross-surface test (sidebar agentEntries, board boardAgentStatus, machines agentStatusOf, panes paneStatus) that must keep agreeing.
