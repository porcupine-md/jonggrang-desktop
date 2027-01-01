---
id: 01MB88FNFCVY5Y5ZP674YH6VY3
kind: convention
title: 'Board ⌘L dock: <Composer recipient="lead" prefix="to" autoFocus onClose store={s}/>, react to composerFocusRequest'
about:
- app/src/screens/board/**
- app/src/screens/agent/Composer.tsx
- app/src/screens/agent/Recipient.tsx
links: []
supersedes: []
by:
  agent: a36
  task: c2-composer
  branch: main
created: 2027-01-01T09:14:52Z
---

Composer focuses its own input on composerFocusRequest changes. The Board (C4) opens the dock when the counter changes while mounted (ignore the value it has at mount); Esc in an empty input calls onClose. RecipientChip/RecipientMenu/recipientsOf in screens/agent/Recipient.tsx serve the empty-board box.
