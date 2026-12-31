---
id: 01MB5X4YWG1TXAYJZWZB6EJQRK
kind: fact
title: Repo has no CI workflow after Tauri removal
about:
- .github/**
- app/**
- bridge/**
links: []
supersedes: []
by:
  agent: a8
  task: cleanup-tauri
  branch: main
created: 2026-12-31T11:18:18Z
---

.github/workflows/build.yml was Tauri-only and was deleted with .github/. The native NSH app (app/ + bridge/) needs a new workflow if CI is wanted.
