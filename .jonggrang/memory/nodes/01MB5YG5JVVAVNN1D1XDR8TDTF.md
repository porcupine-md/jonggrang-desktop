---
id: 01MB5YG5JVVAVNN1D1XDR8TDTF
kind: fact
title: UI kit tests open app/src/ui/gallery.entry.tsx (mounts Gallery); interactive demos write to id:last-action
about:
- app/src/ui/**
links: []
supersedes: []
by:
  agent: a4
  task: ui-kit
  branch: main
created: 2026-12-31T11:41:54Z
---

To test a new component, add it to Gallery.tsx with testIDs and an act(...) call, then assert app.texts('id:last-action'). `text:` selectors can match several views: scope them (`id:palette >> text:worker-2`).
