---
id: 01MB88REVBHNBDQRCBSJVVVZV1
kind: gotcha
title: 'An agent with any done task is never task-less in the UI: taskOfAgent falls back to its latest assigned task'
about:
- app/src/screens/agent/Rail.tsx
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a34
  task: t4
  branch: main
created: 2027-01-01T09:19:40Z
---

store/agentModel.ts taskOfAgent returns the latest non-queued task assigned by name (done included), so the rail's task-less AGENT/RECENT TASKS view only shows for agents never assigned by name (lead, reviewer). Recent tasks match assignee by name or agent id.
