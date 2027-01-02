---
id: 01MBAM8932CVNZMR6PTZ374SHP
kind: decision
title: Desktop sidebar has no "Agents" nav row; count lives in the Agents section header (side-agents-count)
about:
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a35
  task: sidebar-agents-nav-2
  branch: main
created: 2027-01-02T07:19:02Z
---

Nav is Board + Inbox only. id:side-agents no longer exists (tests assert it is absent). ⌘⇧A still goes through Shell.tsx showAgents (last-opened agent, else first). Only the open agent's row is highlighted.
