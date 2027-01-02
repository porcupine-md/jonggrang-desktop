---
id: 01MB7629BWJARN5PSXYE3EXGRQ
kind: gotcha
title: Bash hook blocks any command text containing `.env(` (e.g. Rust Command::env) as an env-file read
about:
- bridge/tests/**
- '**/*.rs'
links: []
supersedes: []
by:
  agent: a25
  task: ssh-session
  branch: main
created: 2026-12-31T23:13:22Z
---

Writing Rust tests that call std::process::Command .env(...) through a bash heredoc/python is DENIED by the PreToolUse hook. Use the Edit/Write tools for such code instead.
