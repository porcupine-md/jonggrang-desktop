---
id: 01MB8J7TC3GNWYEYPNF5EX1ZV9
kind: convention
title: 'agentModel views must not read clock(): time enters only through the recentPanes computed'
about:
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a39
  task: perf-agent-model
  branch: main
created: 2027-01-01T12:05:21Z
---

views/attention use equals that reuse equal objects (sameFields); reading clock() inside views again would rebuild every agent view each tick and re-render the sidebar, Inbox and board (perf C6).
