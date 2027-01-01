---
id: 01MB7S5XMSH9ZC3N552S2PPBW3
kind: fact
title: task_list on a 0.49 host still answers an empty list with the text 'no tasks'
about:
- bridge/src/remote.rs
links: []
supersedes: []
by:
  agent: a30
  task: sdk-049
  branch: main
created: 2027-01-01T04:47:24Z
---

Checked live. Keep the mapping to [] in Remote::task_list (API_GAPS 24).
