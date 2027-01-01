---
id: 01MB7ST648CVKJ4ZJ7ASF8FYBP
kind: convention
title: Never type text into an agent pane showing a prompt box; queue it (store awaitingAnswer)
about:
- app/src/store/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-store
  branch: main
created: 2027-01-01T04:58:28Z
---

agentModel.prompt() and sendQueuedNow hold text while the pane has needsInput, a host confirm, or program_status blocked permission/question: Claude's box takes '1'/'y'+Enter as answers. Only approve(key) writes to such a pane. Screens should call store.prompt, not agentPrompt/paneSend directly.
