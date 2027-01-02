---
id: 01MB8MHG0X1Q4V1NQ1ZK5Z51YZ
kind: decision
title: 'New shell: tab_create in the project''s workspace if in own session, else pane_split ''down'' of the widest pane'
about:
- app/src/store/store.ts
- app/src/screens/overlays/menus.ts
links: []
supersedes: []
by:
  agent: a40
  task: terminal-polish
  branch: main
created: 2027-01-01T12:45:35Z
---

tab_create takes no session: it only reaches the operator's own session. Splitting the focused pane again and again gave ~30-column shells on a real host. store.newShell picks tab_create("shell", root, bare workspace) when the project pane's session is the own one (or there is none), otherwise pane_split(widest, root, "down"). widthShare reads layouts() or falls back to 1/(panes in tab).
