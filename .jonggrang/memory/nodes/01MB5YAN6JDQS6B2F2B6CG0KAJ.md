---
id: 01MB5YAN6JDQS6B2F2B6CG0KAJ
kind: fact
title: Host approval of a pairing is a y/n prompt, not a CLI subcommand
about:
- design/**
- docs/design/**
links: []
supersedes: []
by:
  agent: a5
  task: pencil-mobile
  branch: main
created: 2026-12-31T11:38:53Z
---

jg-cli tunnel.rs: `jonggrang tunnel pair` asks to approve the device in that terminal (y/n) and in an attached candi client; there is no `jonggrang tunnel approve`. Mockups/copy must say that (see WoODv on 04 Mobile).
