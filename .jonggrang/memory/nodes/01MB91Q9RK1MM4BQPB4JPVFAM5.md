---
id: 01MB91Q9RK1MM4BQPB4JPVFAM5
kind: gotcha
title: 'GoToAnything: read overlay-state props (scope) before props.onClose()'
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a35
  task: bb-agent-ui
  branch: main
created: 2027-01-01T16:35:57Z
---

Overlays passes scope/exclude from controller.current(); onClose clears it, so a reactive prop read after closing is undefined (the split picker opened as 'pin'). Capture such props first in select().
