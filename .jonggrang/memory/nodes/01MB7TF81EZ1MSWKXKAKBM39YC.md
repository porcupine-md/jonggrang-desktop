---
id: 01MB7TF81EZ1MSWKXKAKBM39YC
kind: convention
title: v4 §4 keys live in shell/menu.ts SHORTCUTS; keymap() is the §4 table; ⌘L bumps composerFocusRequest
about:
- app/src/shell/menu.ts
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a30
  task: v4-shell
  branch: main
created: 2027-01-01T05:09:58Z
---

The shell binds board/agents/inbox (mod+1-3), agent(n) (mod+4-9), ctrl+tab, mod+alt+a and mod+l. mod+j and mod+t are no longer bound by the shell, so the agent workspace can use them for Conversation and Terminal. The old tab(n), nextTab and view(n) shortcuts are gone. composerFocusRequest is a counter signal: screens with a composer react to changes of it. keymap() returns {group, keys, action, bound} for the palette and the shortcut sheet.
