---
id: 01MB87G98HF53WWEF4558DFVQT
kind: decision
title: The store follows the open project's candi session (ssh/local) via setMachineSession; iroh/lite get a banner
about:
- app/src/store/store.ts
- app/src/shell/Shell.tsx
links: []
supersedes: []
by:
  agent: a35
  task: session-follow
  branch: main
created: 2027-01-01T08:57:44Z
---

store.projectSession() = the open project's session when it differs from the connection's (projects_list session). followProjectSession() runs from setProject and refreshProjects, tries each session once per connection (tried set; followSession() retries) and sets store.switching(S): while set, panes/workspaces/tabs/board are cleared and their snapshots dropped; it clears when projects_list reports S, then the pane slices are re-read. canFollowSession() = machine kind ssh|local && backend.canSetSession(). Shell's SessionBanner shows the state.
