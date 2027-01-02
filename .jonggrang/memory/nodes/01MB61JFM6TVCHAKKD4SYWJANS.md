---
id: 01MB61JFM6TVCHAKKD4SYWJANS
kind: decision
title: Layout switches carry the shown item between desktop nav and mobile nav
about:
- app/src/shell/Shell.tsx
links: []
supersedes: []
by:
  agent: a4
  task: fix-responsive
  branch: main
created: 2026-12-31T12:35:36Z
---

Shell has an effect on layout(): to phone, mobile.open(nav.selection()) unless it is already the top of the current tab's stack; from phone, nav.open(top of mobile stack, 'pin'). Tablet sidebar overlay closes on every switch.
