---
id: 01MB8JVZ2ASDJ3578ZGKMAPB8X
kind: gotcha
title: nsh run from the shared checkout breaks on others' half-saved files; restart by PID once it builds
about:
- design/previews/**
- app/**
links: []
supersedes: []
by:
  agent: a41
  task: terminal-realhost
  branch: main
created: 2027-01-01T12:16:21Z
---

A duplicate `let` in store.ts mid-edit gave a parse-error overlay. A clean copy of HEAD needs a full Rust host rebuild (app/target is 44G, disk 93% full), so wait for a clean build and restart nsh run by its saved PID (the wrapper from setsid/$! is not the nsh PID; record $! without setsid).
