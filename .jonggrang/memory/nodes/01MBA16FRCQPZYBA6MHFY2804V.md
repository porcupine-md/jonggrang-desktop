---
id: 01MBA16FRCQPZYBA6MHFY2804V
kind: gotcha
title: TextView tableCell max-w-* breaks the table grid (phantom empty columns)
about:
- app/src/screens/agent/Markdown.tsx
links: []
supersedes: []
by:
  agent: a35
  task: md-tables
  branch: main
created: 2027-01-02T01:46:00Z
---

Setting max-w on tableCell/tableHeaderCell leaves column tracks wider than the cells, so empty columns appear. Leave cells unconstrained: TextView wraps long cells and scrolls wide tables sideways by itself.
