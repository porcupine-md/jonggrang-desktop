---
id: 01MB6HTDV3VBS0JP5YJNWV46F2
kind: gotcha
title: 'nsh Tree toggles a folder on press itself: don''t also toggle expanded in onItemPress'
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a14
  task: files-git-ui
  branch: main
created: 2026-12-31T17:19:33Z
---

Tree calls onExpandedChange when a folder row is pressed; toggling expanded again in onItemPress cancels it. Load lazy children in onExpandedChange (diff added ids).
