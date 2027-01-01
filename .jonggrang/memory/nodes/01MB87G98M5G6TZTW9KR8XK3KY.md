---
id: 01MB87G98M5G6TZTW9KR8XK3KY
kind: fact
title: 'TwoSessionHost (store/realHost.ts): an ssh mock whose pane_list/workspace_list follow the machine''s session'
about:
- app/src/store/realHost.ts
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a35
  task: session-follow
  branch: main
created: 2027-01-01T08:57:44Z
---

desktop is in main and lapis in ign, both with a pane w1:p1 named lead; teamStatus answers for the connected project. setMachineSession (MockBackend) moves data.projects.session and reconnects. Import it from ../../store/realHost (it is not exported from store/index.ts, which this task did not lease). Use it for session and project-matching tests.
