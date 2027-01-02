---
id: 01MB87YJY2P6TDGXCKH90QRBHA
kind: fact
title: 'MockBackend.v50(): v4 fixture on a 0.50 host, with setAgentState / appendTranscript / deliverNext'
about:
- app/src/store/mock.ts
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a36
  task: store-050
  branch: main
created: 2027-01-01T09:05:33Z
---

Adds MOCK_TOOLS_050, agent states (worker-1 needs_input keys 1/2/3, worker-2 free question, worker-3 working with context_tokens 84000/200000), a host transcript for worker-3 only (others answer supported:false -> pane parsing), hostQueue, harnesses (claude/codex/pi), hostInfo path /usr/local/bin/jonggrang. Wait for store.agentFeatures() !== null after connect before asserting 0.50 behaviour.
