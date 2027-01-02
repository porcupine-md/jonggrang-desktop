---
id: 01MB8K839TW90YAFP1MNCRTBJX
kind: gotcha
title: store/agentModel.ts and screens/agent/model.ts import each other (cycle); keep it call-time only
about:
- app/src/store/agentModel.ts
- app/src/screens/agent/model.ts
links: []
supersedes: []
by:
  agent: a40
  task: v6-prompt-text
  branch: main
created: 2027-01-01T12:22:59Z
---

agentModel imports isReadingPrompt/promptVerb for the sidebar line; agent/model imports isTrustPrompt. Safe only while neither module uses the other's exports at top level (module init). Don't add top-level constants built from the other module.
