---
id: 01MB7W6P9XZ6CN16ERKM7D9M60
kind: decision
title: 'Gone agents: agentViews keeps them, liveAgentViews hides them; paneOfAgent never matches a gone agent'
about:
- app/src/store/agentModel.ts
- app/src/shell/**
- app/src/screens/overlays/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-realhost-check
  branch: main
created: 2027-01-01T05:40:15Z
---

A real host has several projects with agents of the same name (worker-1), and pane lookups by name borrowed another project's pane, so gone workers showed Working. Lists (sidebar, palette, ⌘-order) use store.liveAgentViews(). Board cards use agentViews to keep the past assignee's harness.
