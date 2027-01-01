---
id: 01MB8MR55XV9QEARQZX92F5JY0
kind: gotcha
title: mod+Enter in a multiline nsh Input never reaches its onKeyDown; bind it with keymap while focused
about:
- app/src/screens/**
- app/src/ui/**
links: []
supersedes: []
by:
  agent: a35
  task: stable-fix-1
  branch: main
created: 2027-01-01T12:49:13Z
---

The Composer's cmdEnter flag (set in onKeyDown) was never set in the headless test host. What works: keymap.bind('mod+enter', …, {when:'always', overFocused:true}) in the Input's onFocus, unbind in onBlur and cleanup. Used by Composer.tsx and the Board goal box (Kanban.tsx). Plain Enter with submitBehavior='submit' does reach onSubmit, and Shift+Enter inserts a newline.
