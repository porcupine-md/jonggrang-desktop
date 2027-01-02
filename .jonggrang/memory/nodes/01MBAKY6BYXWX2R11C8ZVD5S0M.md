---
id: 01MBAKY6BYXWX2R11C8ZVD5S0M
kind: convention
title: Conversation rows keyed by rowKey (index|kind|content); host transcript reset keeps items until the refetch swaps
about:
- app/src/screens/agent/**
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a35
  task: send-scroll-jump-2
  branch: main
created: 2027-01-02T07:13:32Z
---

Keying rows by fresh Shown identity re-made every row on each store change (send, state, queue). rowKey in agent/model.ts keeps rows whose content didn't change. agentModel.resetTx sets txRefetch and keeps items; fetchTranscript swaps all pages in at once and drops an in-flight page after a reset. Never clear the items on reset: an empty list clamps the offset to 0.
