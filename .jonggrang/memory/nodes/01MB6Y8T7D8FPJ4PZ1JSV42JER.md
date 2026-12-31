---
id: 01MB6Y8T7D8FPJ4PZ1JSV42JER
kind: gotcha
title: Demo panes end a Claude menu box with an extra '(y/n)' line; paneConfirm reads the box above it
about:
- app/src/screens/panes/model.ts
- app/src/store/mock-data/**
- app/src/store/mock.ts
links: []
supersedes: []
by:
  agent: a17
  task: v3fix2-terminal
  branch: main
created: 2026-12-31T20:57:08Z
---

store/mock-data adds 'Allow Bash(...)? (y/n)' under the box. paneConfirm uses the menu (yes=1, no=esc, always=2, detail) when the line above the (y/n) is a box bottom or an option, and keeps the (y/n) line as the question. Mock promptAnswer accepts 1/2/y as yes and 3/n/esc as no.
