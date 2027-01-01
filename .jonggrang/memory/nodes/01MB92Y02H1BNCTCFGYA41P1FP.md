---
id: 01MB92Y02H1BNCTCFGYA41P1FP
kind: convention
title: 'ApprovalCard keys: window keymap only, no onKeyDown; answers go through answerOnce (one per prompt)'
about:
- app/src/screens/agent/ApprovalCard.tsx
- app/src/screens/agent/Workspace.tsx
links: []
supersedes: []
by:
  agent: a35
  task: bb-agent-ui
  branch: main
created: 2027-01-01T16:57:05Z
---

The card binds 1-9/escape with keymap.bind(when: notEditing) while props.active. Don't add onKeyDown digits back: nsh onKeyDown doesn't consume, so a focused card answered twice (two paneKeys). The panel's keys.handle Esc deny is skipped while the card shows (cardShows). Tests count paneKeys calls, not just regex-match.
