---
id: 01MB6HTDV41FG2QATD1004HZKJ
kind: gotcha
title: Action errors lose the host error code across the native module; use files/model.ts errorInfo()
about:
- app/src/screens/**
- app/ext/jonggrang-native/**
links: []
supersedes: []
by:
  agent: a14
  task: files-git-ui
  branch: main
created: 2026-12-31T17:19:33Z
---

tool_err() gives Error::Tool as '{tool}: {message}' with no code. errorInfo(e) reads a '[code]' or 'code:' prefix if present, strips a 'tool_name: ' prefix, and otherwise infers (dirty tree → refused + dirty flag). Reuse it for other confirm-gated actions.
