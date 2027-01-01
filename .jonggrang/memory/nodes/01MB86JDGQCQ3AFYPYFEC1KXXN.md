---
id: 01MB86JDGQCQ3AFYPYFEC1KXXN
kind: decision
title: App scopes project calls by root path, not name
about:
- app/src/store/**
- bridge/src/remote.rs
links: []
supersedes: []
by:
  agent: a35
  task: send-project-scope
  branch: main
created: 2027-01-01T08:41:25Z
---

store.ts scopeOf(ref) turns a project name into its root path before sending it to the host. A repeated name resolves to its running, most recently used project. The host refuses an ambiguous name with project_ambiguous on every project-scoped call, agent_prompt included. currentProject() keeps the name for the UI; store.projectRoot() gives the path.
