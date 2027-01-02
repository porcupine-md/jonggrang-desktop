---
id: 01MB8JDPMCTFHQ8WEQMD87MANC
kind: gotcha
title: Screen keys in a focusable View's onKeyDown die once a click focuses a child; bind via keymap for the screen's life
about:
- app/src/screens/inbox/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a42
  task: t6
  branch: main
created: 2027-01-01T12:08:34Z
---

Inbox 1/2/3 were in onKeyDown on screen-inbox; pressing a card or button moved key focus off it. Now keymap.bind(digit, …, {when:'notEditing'}) inside InboxScreen (unbound on unmount; ScreenHost unmounts hidden screens), guarded by shell.paneFocused in splits. Don't also handle the key in onKeyDown or it fires twice.
