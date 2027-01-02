---
id: 01MB8KJP093TVYW89ZQWMSSXHA
kind: fact
title: Assistant markdown parsing lives in agent/markdown.ts (model.ts re-exports it)
about:
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a35
  task: v6-firstrun-transcript
  branch: main
created: 2027-01-01T12:28:45Z
---

mdSpans masks `code` before finding **bold**, so bold can wrap code: a span can be {code:true, bold:true}. List-item continuation lines re-parse from the raw source kept in a WeakMap, so markdownBlocks output shapes stayed the same.
