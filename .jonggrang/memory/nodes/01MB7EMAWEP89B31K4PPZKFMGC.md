---
id: 01MB7EMAWEP89B31K4PPZKFMGC
kind: gotcha
title: 'Pencil execute globals keep data, not functions: store helper JS as a string and eval it per call'
about:
- design/**
links: []
supersedes: []
by:
  agent: a28
  task: v4-design
  branch: main
created: 2027-01-01T01:43:02Z
---

A global object of arrow functions is gone in the next execute call (TypeError: not a function). Strings persist: LIB=`...`; then eval(LIB) at the top of each call. They are lost when pen.dev restarts.
