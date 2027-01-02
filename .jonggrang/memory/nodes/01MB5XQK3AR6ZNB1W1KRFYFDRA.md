---
id: 01MB5XQK3AR6ZNB1W1KRFYFDRA
kind: gotcha
title: First `nsh test` in app/ takes ~3 min cold (crate + headless runner build); warm runs <1s
about:
- app/**
links: []
supersedes: []
by:
  agent: a5
  task: nsh-scaffold
  branch: main
created: 2026-12-31T11:28:29Z
---

nsh test runs cargo test of ext/ crates, builds a headless runner with them, then runs *.test.tsx. Cold build ~3 min and app/target ~4.5 GB; concurrent agents serialize on cargo's lock. Rust edits trigger a rebuild; TSX edits don't.
