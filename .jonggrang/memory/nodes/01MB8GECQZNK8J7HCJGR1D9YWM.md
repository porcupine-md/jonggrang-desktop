---
id: 01MB8GECQZNK8J7HCJGR1D9YWM
kind: decision
title: Inbox answers carry agent + promptId and are refused (Not sent notice) if the live prompt differs
about:
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a42
  task: v6-stable-lists
  branch: main
created: 2027-01-01T11:33:59Z
---

Inbox.tsx answerCard() checks attention.ts answerRefusal(answerTarget(it), store.agentView(agent).needsInput). promptId ignores raw_box and the selected option, so redraws don't refuse. Route every new answer path (buttons, digit keys, reply field) through answerCard; never store.approve directly.
