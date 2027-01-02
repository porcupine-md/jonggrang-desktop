---
id: 01MB91Q9RPC7469BTVKR6EQZ2F
kind: fact
title: Shortcut sheet Approvals rows come from the focused agent's open card (withCardOptions)
about:
- app/src/screens/overlays/**
- app/src/shell/menu.ts
links: []
supersedes: []
by:
  agent: a35
  task: bb-agent-ui
  branch: main
created: 2027-01-01T16:35:57Z
---

shell/menu.ts lists allow-once/allow-other/deny only; Overlays replaces the Approvals group with answerButtons of store.focusedAgent()'s needsInput when a permission card is up.
