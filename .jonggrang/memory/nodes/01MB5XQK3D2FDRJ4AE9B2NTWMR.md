---
id: 01MB5XQK3D2FDRJ4AE9B2NTWMR
kind: fact
title: Rust crate app/ext/jonggrang-native exports module `Core`; sync fn = direct value, async fn = Promise
about:
- app/ext/**
- app/App.tsx
links: []
supersedes: []
by:
  agent: a5
  task: nsh-scaffold
  branch: main
created: 2026-12-31T11:28:29Z
---

Register exports in #[native_module("jonggrang-native")] (module/class/register for components). TS decls generate into app/.nsh/types/jonggrang-native.d.ts on first build. Details and Rust->TSX event options in docs/nsh-notes.md.
