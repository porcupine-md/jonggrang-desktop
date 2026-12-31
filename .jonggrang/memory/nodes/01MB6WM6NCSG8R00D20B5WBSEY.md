---
id: 01MB6WM6NCSG8R00D20B5WBSEY
kind: fact
title: 'NSH: onLayout bounds are {origin:{x,y}, size}; jump to a view in a Scroll with ref.reveal({vertical:''start''})'
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a18
  task: v3fix-files
  branch: main
created: 2026-12-31T20:28:24Z
---

ViewRef is not exported from 'nsh'; type the ref structurally ({reveal(o?):void}). FilesView's phone diff uses section onLayout origin.y + Scroll onScroll offset to track the current file, and ignores scroll events for ~700ms after a programmatic jump.
