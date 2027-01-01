---
id: 01MB910Z9SMCF69ZSV8MVACNG3
kind: decision
title: Delta-less task.* events move the card from the event itself (applyTaskEvent), team_status re-read only fills gaps
about:
- app/src/store/delta.ts
- app/src/store/store.ts
links: []
supersedes: []
by:
  agent: a35
  task: latency-052
  branch: main
created: 2027-01-01T16:23:45Z
---

delta.ts TASK_EVENT_STATUS maps kind→status from jg-core tx_set/tx_emit pairs. task.blocked/task.cancelled carry who did it in `agent`, not the assignee, so the assignee is kept or cleared, never taken from the event there. If the host adds or changes a task.* kind, update that table.
