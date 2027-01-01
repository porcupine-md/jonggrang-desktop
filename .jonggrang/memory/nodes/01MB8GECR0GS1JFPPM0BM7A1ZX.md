---
id: 01MB8GECR0GS1JFPPM0BM7A1ZX
kind: decision
title: Sidebar agent order is lead, workers by name (numeric), reviewers last; state is never a sort key
about:
- app/src/shell/Sidebar.tsx
- app/src/shell/Shell.tsx
links: []
supersedes: []
by:
  agent: a42
  task: v6-stable-lists
  branch: main
created: 2027-01-01T11:33:59Z
---

sortAgentViews in Sidebar.tsx, also used by Shell for Ctrl+N agent shortcuts, so shortcut numbers no longer shift as agents change state.
