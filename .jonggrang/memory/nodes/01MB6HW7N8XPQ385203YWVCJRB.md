---
id: 01MB6HW7N8XPQ385203YWVCJRB
kind: fact
title: 'Simulate a 0.47 host in the mock: grantValue = null and drop 0.48 names from tools before connect'
about:
- app/**/*.entry.tsx
- app/src/store/mock.ts
links: []
supersedes: []
by:
  agent: a12
  task: machines-host-ui
  branch: main
created: 2026-12-31T17:20:32Z
---

See machines.entry.tsx oldHost() and board/board.oldhost.entry.tsx. store.supports() is true while tools is empty, so filter MOCK_TOOLS; don't empty it.
