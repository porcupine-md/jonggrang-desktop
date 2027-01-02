---
id: 01MB8MHG0Z8XB5MHZ037ANQSFX
kind: convention
title: 'Shell names come from overlays shellName(): ''shell N'' by candi pane number; title (else cwd) is the subtitle'
about:
- app/src/screens/overlays/status.ts
- app/src/shell/Sidebar.tsx
- app/src/screens/overlays/entries.ts
links: []
supersedes: []
by:
  agent: a40
  task: terminal-polish
  branch: main
created: 2027-01-01T12:45:35Z
---

Use the same name everywhere: sidebar, palette and openNewShell. The NavItem key includes the name, so a different name opens a different tab and breaks the row highlight. overlays shellPanes is scoped through store.projectPanes() (root + session, falling back to the board's project), and the sidebar uses it. shell/status.ts shellPanes (name-scoped) is still used by realhost.test.
