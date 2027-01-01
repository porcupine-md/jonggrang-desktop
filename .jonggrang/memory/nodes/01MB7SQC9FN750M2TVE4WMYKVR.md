---
id: 01MB7SQC9FN750M2TVE4WMYKVR
kind: module
title: 'v4 agent model: store.agentViews / attention / queue / transcript live in src/store/agentModel.ts'
about:
- app/src/store/**
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-store
  branch: main
created: 2027-01-01T04:56:56Z
---

createStore spreads createAgentModel's API: agentViews(), agentView(name), attention(), attentionCount() (amber nav count), attentionIn(section), attentionCounts(), transcript(agent) + watchTranscript(agent), queuePrompt/editQueued/removeQueued/sendQueuedNow, prompt(agent,text) → 'sent'|'queued', approve(agent,key), typeToPane, stopAgent (Escape; store.stop() still stops loops), newTask(text) → agent_prompt to the lead, setFocusedAgent (suppresses notifications), setUserLanes, setLeaseRequests, gateLog(task). Pure helpers: agentStatesOf, attentionItemsOf, TranscriptCache.
