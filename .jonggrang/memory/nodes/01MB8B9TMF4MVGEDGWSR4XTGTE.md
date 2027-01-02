---
id: 01MB8B9TMF4MVGEDGWSR4XTGTE
kind: gotcha
title: 'nsh test''s platform may differ from the app''s: don''t compare key hints with shortcutLabel() inside the test'
about:
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a34
  task: v5-fix-board-toasts
  branch: main
created: 2027-01-01T10:04:07Z
---

The drawer test got ⌘⏎ from shortcutLabel in the test process while the app drew Ctrl+⏎. Match with a regex that accepts either form.
