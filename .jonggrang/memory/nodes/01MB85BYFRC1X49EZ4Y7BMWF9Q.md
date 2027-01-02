---
id: 01MB85BYFRC1X49EZ4Y7BMWF9Q
kind: gotcha
title: Sidebar activity line falls back to program_status.msg, so rows read 'Working'
about:
- app/src/store/agentModel.ts
- app/src/shell/Sidebar.tsx
links: []
supersedes: []
by:
  agent: a36
  task: fidelity-audit
  branch: main
created: 2027-01-01T08:20:25Z
---

store/agentModel.ts activityOf only uses needsInput/confirm/failed gate, else pane program_status msg. The mockup wants the last tool item (verb + target + ±); needs a transcript/screen read for non-focused agents.
