---
id: 01MB8MHG10QMKB4GBFX9ZH8WRP
kind: gotcha
title: 'events_history must not go out while the host scope is a project NAME: wait for the root (ledgerScopeReady)'
about:
- app/src/store/store.ts
- app/src/store/store.test.tsx
links: []
supersedes: []
by:
  agent: a40
  task: terminal-polish
  branch: main
created: 2027-01-01T12:45:35Z
---

After connect by name, team_status can come back before projects_list. events_history with the name failed on a real host ('candi is not running'). refreshTeam skips the ledger until the scope is a path, or the loaded project list does not know the name. refreshProjects reads the ledger when it re-scopes. The test slows mock.projects by 150ms to reproduce this; without the delay it passes even with the bug.
