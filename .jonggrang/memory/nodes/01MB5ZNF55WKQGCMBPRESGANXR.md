---
id: 01MB5ZNF55WKQGCMBPRESGANXR
kind: decision
title: jonggrang-sdk is a git dep pinned to rev 625211c5 (v0.47.0); bump rev in bridge and spikes/mobile-sdk together
about:
- bridge/**
- app/ext/**
- spikes/mobile-sdk/**
links: []
supersedes:
- 01MB5X5H81W9KH8QVMAYGR5PX4
by:
  agent: a7
  task: sdk-git-dep
  branch: main
created: 2026-12-31T12:02:16Z
---

No more ../jonggrang2 path. For local SDK work put [patch."https://github.com/porcupine-md/jonggrang"] jonggrang-sdk + jonggrang-sdk-core paths in repo-root .cargo/config.toml (gitignored); see bridge/README.md. Never commit lockfiles changed while the patch is on.
