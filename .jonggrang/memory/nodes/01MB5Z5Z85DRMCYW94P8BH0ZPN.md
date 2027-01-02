---
id: 01MB5Z5Z85DRMCYW94P8BH0ZPN
kind: convention
title: Screens take ScreenProps {store, shell, item} from src/screens/types.ts and navigate via shell.open(item, mode)
about:
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a5
  task: app-shell-v2
  branch: main
created: 2026-12-31T11:53:49Z
---

NavItem = view | agent | machine | project; itemKey/itemLabel there. Shell mounts entries listed in src/screens/README.txt via src/shell/ScreenHost.tsx; keep export names and root testID screen-<name> (shell.test.tsx asserts them). Screens must not import src/shell.
