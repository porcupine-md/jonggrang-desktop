---
id: 01MBA16FRATED1TKWNNAB817TZ
kind: decision
title: Agent markdown renders via nsh TextView (Markdown.tsx), not the hand parser
about:
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a35
  task: md-tables
  branch: main
created: 2027-01-02T01:46:00Z
---

app/src/screens/agent/Markdown.tsx wraps TextView with Conversation classes (14/21 scale), agentMarkdown() preprocessing, selectable, links="open", code copy and a Copy-as-markdown table action. Use it (exported from Transcript.tsx too) for any agent text. mdSpans/markdownBlocks in markdown.ts are legacy, kept only for transcript.test.tsx; delete them when that test drops them.
