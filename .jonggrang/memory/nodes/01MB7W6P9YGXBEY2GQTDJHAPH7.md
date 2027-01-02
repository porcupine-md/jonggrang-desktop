---
id: 01MB7W6P9YGXBEY2GQTDJHAPH7
kind: gotcha
title: jonggrang 0.49 on this machine forwards pane.mark_seen to an older candi that rejects it
about:
- app/src/store/store.ts
- app/src/shell/Toasts.tsx
links: []
supersedes: []
by:
  agent: a34
  task: v4-realhost-check
  branch: main
created: 2027-01-01T05:40:15Z
---

The error is 'Not found: candi pane.mark_seen: … unknown variant' (not unsupported:), followed by every candi method. store.markSeen swallows it and stops calling. Error toasts clip at ERROR_TOAST_CHARS (numberOfLines did not cap them).
