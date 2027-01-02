---
id: 01MBA1ATXXKXPFXKBEMZ519BRK
kind: fact
title: Agent markdown component lives in app/src/screens/agent/MarkdownView.tsx (export `Markdown`)
about:
- app/src/screens/agent/**
links: []
supersedes: []
by:
  agent: a35
  task: ci-md-casing
  branch: main
created: 2027-01-02T01:48:23Z
---

Renamed from Markdown.tsx because it collided with markdown.ts on case-insensitive filesystems (CI path-casing check). Older memory nodes that say Markdown.tsx mean MarkdownView.tsx. Use it (also re-exported from Transcript.tsx) for any agent text.
