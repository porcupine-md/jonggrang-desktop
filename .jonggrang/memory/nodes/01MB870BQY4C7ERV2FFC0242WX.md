---
id: 01MB870BQY4C7ERV2FFC0242WX
kind: decision
title: '0.50 agent API is feature-detected: Remote::features / Jg.agentFeatures from tools/list'
about:
- bridge/src/agents.rs
- app/ext/jonggrang-native/src/lib.rs
- app/src/store/**
links: []
supersedes: []
by:
  agent: a36
  task: sdk-050
  branch: main
created: 2027-01-01T08:49:02Z
---

0.50 did not bump the operator protocol. Features{transcript, agent_state, prompt_queue, interrupt, harness_status}; agent_state has no tool and is inferred from agent_transcript. On a 0.49 host keep parseTranscript/detectNeedsInput, the app's in-memory queue and paneKeys esc (Remote::interrupt_agent does the esc fallback when given a pane). agent_prompt_with only sends queue/answer when set.
