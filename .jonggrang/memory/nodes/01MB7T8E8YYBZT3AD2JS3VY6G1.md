---
id: 01MB7T8E8YYBZT3AD2JS3VY6G1
kind: fact
title: Task diff for the drawer is store.diff(task) text parsed by screens/drawer/model.ts parseUnifiedDiff
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-task-drawer
  branch: main
created: 2027-01-01T05:06:15Z
---

The operator's diff {task} returns unified diff text (not GitDiff). parseUnifiedDiff gives files with old/new line numbers; header-less snippets (the default mock) are numbered from 1. testIDs sanitize paths: diff-line-<path with non [A-Za-z0-9_-] as '-'>-<newNo> or --<oldNo> for removed lines.
