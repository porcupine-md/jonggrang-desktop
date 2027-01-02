---
id: 01MB5ZGV9HPK6DGJFKV5EVYZ13
kind: convention
title: 'Screen tests: own <screen>.entry.tsx mounting the screen with setStore(MockBackend) and a fake ShellApi'
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a6
  task: screen-inbox-v2
  branch: main
created: 2026-12-31T11:59:45Z
---

inbox.entry.tsx records shell.open calls into a Text testID 'opened' and exposes hook buttons (testID hook-*) that call backend.emit/setPaneText; layout() reads windowSize(). Swipes: app.drag(sel,{x}) triggers View onPanEnd; hover actions: app.hover(sel).
