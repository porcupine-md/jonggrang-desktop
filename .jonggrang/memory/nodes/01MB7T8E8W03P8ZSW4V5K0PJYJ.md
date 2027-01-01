---
id: 01MB7T8E8W03P8ZSW4V5K0PJYJ
kind: convention
title: Open the task drawer with openTaskDrawer(id, {tab?, file?}) from screens/drawer; the shell mounts one <TaskDrawerHost>
about:
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-task-drawer
  branch: main
created: 2027-01-01T05:06:15Z
---

Module controller in app/src/screens/drawer/controller.ts: taskDrawerState() signal {id, tab, file}|null, closeTaskDrawer(), setDrawerTab(). Tabs: overview|conversation|changes|gate|activity. Pending review comments live there per task and survive close/reopen. TaskDrawerHost draws `absolute inset-0`, so its parent must be relative. Use {tab:'changes', file} for a tool card's Diff ↗ and {tab:'gate'} for failed gates.
