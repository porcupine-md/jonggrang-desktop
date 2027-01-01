---
id: 01MB8FR99XTTA9P9093ZGT82YZ
kind: fact
title: '0.51 host needs_input shapes: plain question vs plan vs AskUserQuestion'
about:
- app/src/store/agentModel.ts
- bridge/src/screen.rs
links: []
supersedes: []
by:
  agent: a40
  task: question-reply
  branch: main
created: 2027-01-01T11:21:55Z
---

Plain end-of-turn question: {text:<question>, answer_keys:[]} with no kind/tool/options. ExitPlanMode: text 'Claude Code needs your approval for the plan', keys 1,2,3. AskUserQuestion: 'Claude needs your permission', keys 1,2,3. Tell plan and picker apart by the pending tool; rows come from the screen (bridge screen.rs). agent_prompt answer:true replies but returns queued:true.
