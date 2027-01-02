---
id: 01MB5ZNF56YCJJJK1G5KVB8BQG
kind: gotcha
title: 'Don''t create .cargo/config.toml in the shared checkout to test an override: every agent''s cargo picks it up'
about:
- bridge/**
- app/ext/**
links: []
supersedes: []
by:
  agent: a7
  task: sdk-git-dep
  branch: main
created: 2026-12-31T12:02:16Z
---

Test [patch] overrides in a scratch copy of the crate with its own .cargo/config.toml (CARGO_TARGET_DIR can point at bridge/target to reuse the build).
