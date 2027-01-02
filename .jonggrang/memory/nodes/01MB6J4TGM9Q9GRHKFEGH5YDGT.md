---
id: 01MB6J4TGM9Q9GRHKFEGH5YDGT
kind: gotcha
title: Mock ledger deltas carry the whole mock agent row (incl. usage/model), unlike a real host
about:
- app/src/store/mock.ts
- app/src/screens/**/*.entry.tsx
links: []
supersedes: []
by:
  agent: a16
  task: store-delta-fixes-2
  branch: main
created: 2026-12-31T17:25:14Z
---

So harness hooks that mutate mock.data.board.agents then call backend.ledger('agent', ...) still update the UI. Don't rely on that for real-host behaviour: a real agent delta has only id,name,role,kind,status,pane_id,context_used,last_seen.
