---
id: 01MB87YJY1N0N96EFCMAM04SSK
kind: convention
title: Queue chip on 0.50 mirrors agent_prompt_list; QueuedPrompt.hostId set means host-held
about:
- app/src/store/**
- app/src/screens/agent/**
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a36
  task: store-050
  branch: main
created: 2027-01-01T09:05:33Z
---

store.prompt on a 0.50 host calls agentPrompt without options (host queues while working/needs_input) and sets the chip from {queued, queued_id, position}. editQueued = cancel + agentPrompt {queue:true}; sendQueuedNow = agentPromptSendNow; removeQueued = cancel. All three are async now. Entries with hostId never auto-send; volatile=false. A refresh in flight can briefly re-show a removed chip until the cancel's agent.prompt event: tests must wait, not assert at once.
