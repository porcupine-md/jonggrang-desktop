---
id: 01MB5ZNPSWJP61A4GYZSXVWHV3
kind: convention
title: 'Shell test entry has hidden hook buttons: hook-connect, hook-block-w1, hook-done-w2'
about:
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a6
  task: app-toasts
  branch: main
created: 2026-12-31T12:02:24Z
---

src/shell/shell.entry.tsx renders 1px buttons bottom-left that connect devbox and emit agent_status on the MockBackend; toasts use testIDs app-toast-<agent>(-body|-open|-close); badges side-inbox-needs/-done, bottom-inbox-done.
