---
id: 01MB6JZ1A3SEJYY730C61AEHYE
kind: gotcha
title: nsh style rejects calc(); ToastStack overlaps toasts so only the newest is pressable
about:
- app/src/shell/**
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a15
  task: shell-error-toast
  branch: main
created: 2026-12-31T17:39:33Z
---

style {bottom: 'calc(… + env())'} warns 'invalid value' and is dropped; use a class offset plus marginBottom: env(safe-area-inset-bottom). In tests, toasts in a ToastStack overlap: pressing an older toast's button reports 'is covered'; press the newest (nth=last) first.
