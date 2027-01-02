---
id: 01MB8FR99V0V5DGVEC735YSP2F
kind: gotcha
title: 'agentModel''s clock only ticks while output is recent: time-based rules need their own reason to tick'
about:
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a40
  task: question-reply
  branch: main
created: 2027-01-01T11:21:55Z
---

tick() sets clock only when some agent had output within workingWindowMs; the Inbox question hold never expired until holdUntil was added. Any new rule on clock() (holds, timeouts) must extend that condition.
