---
id: 01MB7FK50G7BPBCNXH1PVAWS9F
kind: gotcha
title: 'Pencil execute: eval(LIB) does not leak const declarations; declare helpers as bare assignments'
about:
- design/**
links: []
supersedes: []
by:
  agent: a28
  task: v4-design
  branch: main
created: 2027-01-01T01:59:52Z
---

A LIB string of `const F=(...)=>...` evaluated with eval(LIB) gives ReferenceError: F is not defined later in the same call (const is scoped to the eval). Write the helpers as `F=(...)=>...` (no const/let) so eval(LIB) defines them for the rest of the call. Store the LIB string itself as a global so it survives between calls.
