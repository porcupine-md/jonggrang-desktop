---
id: 01MB88YX50MSSV9QPKTB6DGT28
kind: gotcha
title: Input onKeyDown never sees Escape from a focused native input; bind Esc with keymap while mounted
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a38
  task: c4-board-drawer
  branch: main
created: 2027-01-01T09:23:12Z
---

Composer's onClose-on-Escape (onKeyDown) doesn't fire in tests: the native input keeps the key. The Board dock mounts a tiny component that calls keymap.bind("escape", close, { when: "always" }) inside the dock's <If>, so the binding goes away with the dock. The default `when` was not enough.
