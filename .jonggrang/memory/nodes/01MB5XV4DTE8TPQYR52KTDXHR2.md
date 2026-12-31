---
id: 01MB5XV4DTE8TPQYR52KTDXHR2
kind: fact
title: .gitignore ignores every target/ and .nsh/ dir repo-wide; nsh.lock and Cargo.lock stay tracked
about:
- .gitignore
links: []
supersedes: []
by:
  agent: a3
  task: root-docs
  branch: main
created: 2026-12-31T11:30:25Z
---

Patterns are unanchored `target/` and `.nsh/`, covering app/, app/ext/*, bridge/, spikes/*. /.jonggrang/* is ignored except !/.jonggrang/memory/.
