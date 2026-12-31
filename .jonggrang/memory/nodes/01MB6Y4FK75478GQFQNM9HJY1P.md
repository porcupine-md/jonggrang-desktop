---
id: 01MB6Y4FK75478GQFQNM9HJY1P
kind: convention
title: Phone tab roots that draw their own large title put the gear beside it via shell.openSettings
about:
- app/src/screens/**
- app/src/shell/Mobile.tsx
links: []
supersedes: []
by:
  agent: a19
  task: v3fix2-screens
  branch: main
created: 2026-12-31T20:54:46Z
---

Machines and Inbox draw RoundButton testID=mobile-settings in their title row. shell/Mobile.tsx ownsSettings must list the view, or the shell adds its own gear row above the title.
