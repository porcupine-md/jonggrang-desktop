---
id: 01MB8KNNR8TKVB8H6VXS339KAQ
kind: convention
title: 'Answer buttons: AnswerButtonView (agent/ApprovalCard.tsx) is shared by the workspace and Inbox cards'
about:
- app/src/screens/agent/ApprovalCard.tsx
- app/src/screens/inbox/Inbox.tsx
links: []
supersedes: []
by:
  agent: a40
  task: v6-inbox-polish
  branch: main
created: 2027-01-01T12:30:24Z
---

Middle choices are min-w-0 shrink with line-clamp-1 and a tooltip element (nsh tooltip takes an element, not a string); Deny and Allow once are shrink-0, so the row never wraps. Pass testID/style to reuse it.
