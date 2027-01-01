---
id: 01MB8HG61TMQDRH2W4NZ2K4A56
kind: convention
title: Context-menu confirms go through MenuContext.confirm (drawn ConfirmDialog), testable by id
about:
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a40
  task: t5
  branch: main
created: 2027-01-01T11:52:26Z
---

ItemContextMenu passes confirm(spec) into menus; it renders <ConfirmDialog testID=`${testID}-confirm`> only while open. Entries that need it (Close Shell…) are hidden when ctx.confirm is absent. The older AlertDialog confirm (Stop, Forget) is native and not drivable in tests.
