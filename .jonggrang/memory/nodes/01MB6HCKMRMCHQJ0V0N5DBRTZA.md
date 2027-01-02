---
id: 01MB6HCKMRMCHQJ0V0N5DBRTZA
kind: gotcha
title: '#[module] fn params cannot be JS reserved words (e.g. delete); nsh build refuses'
about:
- app/ext/**
links: []
supersedes: []
by:
  agent: a12
  task: native-api-0-48
  branch: main
created: 2026-12-31T17:12:00Z
---

session_kill uses delete_state for that reason.
