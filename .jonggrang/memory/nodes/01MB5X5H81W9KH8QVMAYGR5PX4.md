---
id: 01MB5X5H81W9KH8QVMAYGR5PX4
kind: decision
title: jg-bridge path-depends on ../../jonggrang2/crates/jonggrang-sdk and is its own cargo workspace
about:
- bridge/**
- src-tauri/**
- app/**
links: []
supersedes: []
by:
  agent: a3
  task: sdk-bridge
  branch: main
created: 2026-12-31T11:18:37Z
---

bridge/Cargo.toml has an empty [workspace] and a path dep to a sibling jonggrang2 checkout (comment shows the git form). Builds need that checkout next to jonggrang-desktop. Switch to the git dep when the SDK API settles.
