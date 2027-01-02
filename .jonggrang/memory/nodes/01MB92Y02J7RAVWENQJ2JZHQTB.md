---
id: 01MB92Y02J7RAVWENQJ2JZHQTB
kind: fact
title: screens/agent tests can open ../../shell/shell.entry.tsx to check a real shell split
about:
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a35
  task: bb-agent-ui
  branch: main
created: 2027-01-01T16:57:05Z
---

Recipe: hook-connect, side-agent-worker-1, mod+k, type @worker-2, mod+enter, then id:split-0 / id:split-1. workspace050.test.tsx BB-04 checks 1280x800 and 1440x900 this way without leasing app/src/shell.
