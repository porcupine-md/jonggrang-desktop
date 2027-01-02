---
id: 01MB8KJP07CSRRY3AW8SJ74A18
kind: gotcha
title: A done or approval task's `note` is its commit hash; the real note is task_get's `checkpoint`
about:
- app/src/screens/drawer/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a35
  task: v6-firstrun-transcript
  branch: main
created: 2027-01-01T12:28:45Z
---

jg-core stores the gate commit sha in Task.note once done/approval. task_note text comes back from task_get as `checkpoint {text, by, at}`. drawer/model.ts taskNote() puts the checkpoint first and hides a bare sha.
