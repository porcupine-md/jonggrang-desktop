---
id: 01MB7VABTNS5MHSQQQ0J5WEXAH
kind: convention
title: shell.entry reaches the desktop nav via Shell's onNav prop; hook-open-host opens host tab w1:t1
about:
- app/src/shell/shell.entry.tsx
- app/src/shell/*.test.tsx
links: []
supersedes: []
by:
  agent: a31
  task: v4-shell-wiring
  branch: main
created: 2027-01-01T05:24:47Z
---

The v4 desktop has no host tab chips, so tests open a host split with press('id:hook-open-host') after hook-connect; it renders id:host-tab-view with id:hpane-w1-p2.
