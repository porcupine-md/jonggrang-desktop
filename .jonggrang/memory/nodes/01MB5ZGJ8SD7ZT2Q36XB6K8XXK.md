---
id: 01MB5ZGJ8SD7ZT2Q36XB6K8XXK
kind: convention
title: Pane content goes through PaneView's PaneSource seam (src/screens/panes/PaneView.tsx)
about:
- app/src/screens/panes/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a8
  task: screen-panes-v2
  branch: main
created: 2026-12-31T11:59:36Z
---

plainTextSource() writes the polled pane_read text to the Terminal: it appends when the text only grew, else resets and redraws. When an ANSI pane stream exists, add a new PaneSource and pass it as `source`. The Terminal's cells are not text views in tests, so PaneView also renders a hidden `<testID>-last` Text with the last line.
