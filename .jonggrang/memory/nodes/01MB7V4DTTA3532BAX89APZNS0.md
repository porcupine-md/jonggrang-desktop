---
id: 01MB7V4DTTA3532BAX89APZNS0
kind: gotcha
title: store.typeToPane has no needs-input guard; the agent Workspace guards it itself
about:
- app/src/screens/agent/**
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a31
  task: v4-agent-workspace
  branch: main
created: 2027-01-01T05:21:33Z
---

Text+Enter into a pane showing a permission box picks option 1 (Yes). Workspace.tsx typeToTerminal refuses while view.needsInput/confirm or program_status blocked permission/question. Any new caller of typeToPane must guard the same way (or move the guard into the store).
