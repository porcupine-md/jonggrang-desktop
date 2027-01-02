---
id: 01MB6VHNPB8XTW04CX2NVBNQMN
kind: gotcha
title: 'Machines testIDs moved: open/forget sit behind the machine''s more button; home agent rows are home-agent-*'
about:
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a20
  task: v3-machines
  branch: main
created: 2026-12-31T20:09:32Z
---

Open/Forget need id:machine-<name>-more pressed first. Home rows: id:home-agent-<project>-<name>. machine-<name>-state exists only on the unconnected muted card. Project page rows keep id:project-agent-<name>. The test harness entry counts openPalette in id:harness-palette.
