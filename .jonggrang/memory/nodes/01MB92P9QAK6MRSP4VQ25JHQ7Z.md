---
id: 01MB92P9QAK6MRSP4VQ25JHQ7Z
kind: fact
title: Approval tasks are always Inbox review items; reviewer-held ones carry verb REVIEWER_VERB and aren't counted
about:
- app/src/store/agentModel.ts
- app/src/screens/inbox/**
- app/src/screens/overlays/entries.ts
links: []
supersedes: []
by:
  agent: a35
  task: bb-state
  branch: main
created: 2027-01-01T16:52:53Z
---

attentionItemsOf lists every approval task under Reviews: the queue's entries plus board tasks missing from the queue. attentionCountOf skips review items whose verb is REVIEWER_VERB. The palette (overlays/entries.ts) de-dupes Approve commands against the reviews list.
