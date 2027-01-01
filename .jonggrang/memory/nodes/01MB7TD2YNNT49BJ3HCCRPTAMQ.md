---
id: 01MB7TD2YNNT49BJ3HCCRPTAMQ
kind: gotcha
title: keymap.bind without `when` did not fire for mod+enter while an nsh Input had focus (tests)
about:
- app/src/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-task-drawer
  branch: main
created: 2027-01-01T05:08:48Z
---

In drawer tests app.keyboard.press("mod+enter") with focus in an Input neither hit the default keymap binding nor fired the Input's onSubmit. To handle a shortcut inside a text field, bind it with { when: "always" } and branch in the handler on your own editing state.
