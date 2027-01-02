---
id: 01MB6WM6NDPXE1SBZ0JN8SC5D2
kind: decision
title: 'Files: staging and commit live only in the Commit sheet; lists show no stage controls'
about:
- app/src/screens/files/**
links: []
supersedes: []
by:
  agent: a18
  task: v3fix-files
  branch: main
created: 2026-12-31T20:28:24Z
---

Desktop 'Commit…' (id commit-open) in the column header, phone ⋯ menu (files-more) → Commit…; sheet body id commit-box, rows commit-file-<key> with stage-/unstage- buttons. File lists are ordered by task group, then modified before added (orderedGroups), never staged-first.
