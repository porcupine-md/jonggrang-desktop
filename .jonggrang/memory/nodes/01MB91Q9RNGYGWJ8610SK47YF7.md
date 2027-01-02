---
id: 01MB91Q9RNGYGWJ8610SK47YF7
kind: decision
title: Recipient ⌘-numbers = sidebar agentOrder index; pane-less agents dropped but keep numbering
about:
- app/src/screens/agent/Recipient.tsx
links: []
supersedes: []
by:
  agent: a35
  task: bb-agent-ui
  branch: main
created: 2027-01-01T16:35:57Z
---

RecipientOption.number is the global ⌘N (same as Shell openAgentAt over liveAgentViews); the menu's Ctrl+N picks the row with that number, not the Nth shown row.
