---
id: 01MB5ZGF5C1SCWQ91YHKZF8Y6Q
kind: module
title: src/screens/files/model.ts has diff parsing, the fallback file tree and memory/report normalizers
about:
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a5
  task: screen-files-v2
  branch: main
created: 2026-12-31T11:59:33Z
---

parseDiff, buildTree/globBase, toMemoryNodes/toMemoryNode, toTaskCommits, FILE_STATUS, MEMORY_KIND. Reuse them for any diff list (task detail, inspector) and memory list instead of re-parsing. Folder ids in buildTree end in '/'.
