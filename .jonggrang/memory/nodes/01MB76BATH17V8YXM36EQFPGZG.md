---
id: 01MB76BATH17V8YXM36EQFPGZG
kind: fact
title: This computer is a builtin machine entry until first connect
about:
- app/src/store/**
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a24
  task: ssh-local-ui
  branch: main
created: 2026-12-31T23:18:19Z
---

machines() lists store==='builtin' 'This computer' while a local jonggrang is found; store.connectMachine(m) calls addLocalMachine first, then connects. Hide rename/forget for builtin. MockBackend: localFound, stdioSupported (false = mobile build), savedSsh, sshFailures[target], sessionSupport.
