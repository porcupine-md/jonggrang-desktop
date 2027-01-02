---
id: 01MB8HG61R477PJDEDH5HYWB0Y
kind: decision
title: 'New shell: pane_split from a pane of the open project, tab_create only as fallback'
about:
- app/src/store/store.ts
- app/src/screens/overlays/menus.ts
links: []
supersedes: []
by:
  agent: a40
  task: t5
  branch: main
created: 2027-01-01T11:52:26Z
---

store.newShell() splits the open project's focused (non-board) pane with cwd = project root; tab_create has no project/session arg and lands in the operator's own session, so it is used only when the project has no pane here or the host lacks pane_split. The new id is qualified with the source pane's session.
