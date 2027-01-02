---
id: 01MB7WMFKG16BZ7NCJQV8BA9MW
kind: gotcha
title: Hook/board prompts are drawn as `❯ …` user prompts; agent/model.ts systemPrompt reclassifies them
about:
- app/src/screens/agent/**
- app/src/screens/drawer/**
links: []
supersedes: []
by:
  agent: a34
  task: v4-transcript-real
  branch: main
created: 2027-01-01T05:47:47Z
---

[Link: N message(s) received], [jonggrang] board update:, 'Task X (…) passed its gate and awaits your review', ▶ resume, <system-reminder>, and the 'You are worker-N, a claude worker in a jonggrang team' launch prompt become Shown kind 'system' (tx-system card). Other transcript consumers (drawer TranscriptRow) still see type user.
