---
id: 01MB6SPD99W5EGTQ31P24V0ZAW
kind: gotcha
title: Pencil stroke is a colour string plus strokeWidth; per-side via strokeWidth:{bottom:1}
about:
- design/**
links: []
supersedes: []
by:
  agent: a17
  task: pencil-v3-system
  branch: main
created: 2026-12-31T19:37:10Z
---

stroke:{fill:..,thickness:..} fails with '/stroke/type expected'. Use stroke:"$v3-hairline",strokeWidth:1, or strokeWidth:{bottom:1} for a bottom hairline only.
