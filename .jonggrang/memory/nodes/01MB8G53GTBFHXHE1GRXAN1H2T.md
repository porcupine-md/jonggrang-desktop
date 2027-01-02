---
id: 01MB8G53GTBFHXHE1GRXAN1H2T
kind: fact
title: Recheck sweep re-reads quiet working panes and blocked-without-parse panes, not only panes with a prompt
about:
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a40
  task: v6-needs-you
  branch: main
created: 2027-01-01T11:28:55Z
---

sweepPanes(now) in the tick: needsInput panes + agents whose program_status/host says blocked/needs_input but nothing was parsed (trust dialog from before connect) + working agents with no output for quietMs. Each costs a pane_read every recheckMs.
