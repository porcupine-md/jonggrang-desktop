---
id: 01MB6VKXZNFBQEB1AV59Y08AZ0
kind: decision
title: 'Inbox v3 buckets: pinned/needs/failed/done/working/idle; approval tasks are Done rows; no ''approval'' bucket'
about:
- app/src/screens/inbox/**
- app/src/shell/Toasts.tsx
links: []
supersedes: []
by:
  agent: a21
  task: v3-inbox
  branch: main
created: 2026-12-31T20:10:46Z
---

model.ts BUCKET_ORDER changed: error status goes to 'failed' (inboxCounts.needs still counts it, for the badge/toasts). Review tasks are kind 'task' rows in 'done' with detail 'gate passed, waiting for approval'. InboxRow has a new `title` (task title or agent name). DesktopRow/MobileRow were replaced by one Row(mobile flag).
