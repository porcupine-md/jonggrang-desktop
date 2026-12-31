---
id: 01MB5ZGJ8V0134DXFGYCR3AR6N
kind: gotcha
title: 'store.setVisiblePanes replaces the whole set: mounted views must union with it'
about:
- app/src/screens/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a8
  task: screen-panes-v2
  branch: main
created: 2026-12-31T11:59:36Z
---

createPaneController adds its own pane id to store.visiblePanes() inside untracked() and removes it on cleanup. Calling setVisiblePanes([id]) from each split would make the splits fight and drop the others to 1 Hz polling.
