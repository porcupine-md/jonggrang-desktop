---
id: 01MBA16FRB4J9M2K73V6YJ3EQZ
kind: gotcha
title: GFM splits table cells at | even inside `code`; agentMarkdown() escapes them
about:
- app/src/screens/agent/markdown.ts
- app/src/screens/agent/Markdown.tsx
links: []
supersedes: []
by:
  agent: a35
  task: md-tables
  branch: main
created: 2027-01-02T01:46:00Z
---

TextView follows GFM: `a | b` in a table cell breaks into two cells. agentMarkdown() escapes pipes in code spans on table rows only (not in fences or prose). Always pass agent text through it before TextView/TextView.parse.
