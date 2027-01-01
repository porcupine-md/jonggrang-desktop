---
id: 01MB8JDPMDDE7DKVDN3ZMD5P4D
kind: convention
title: diffTotals excludes .jonggrang/memory/ nodes; use isMemoryFile from drawer/model.ts
about:
- app/src/screens/drawer/**
links: []
supersedes: []
by:
  agent: a42
  task: t6
  branch: main
created: 2027-01-01T12:08:34Z
---

diffTotals returns {files, additions, deletions, memory}: files/± count code only, memory counts nodes apart. DiffFile.status is added/deleted/modified from the git header. approveRule(status): only 'approval' can approve; 'done' gets a no-reviewer note.
