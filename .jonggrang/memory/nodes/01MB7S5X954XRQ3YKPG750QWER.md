---
id: 01MB7S5X954XRQ3YKPG750QWER
kind: gotcha
title: 'Claude Code 2.1 screens: user prompt is `❯ `, tool calls often collapse to `Read 1 file, ran 6 shell commands`'
about:
- bridge/src/screen.rs
- bridge/tests/fixtures/screens/**
- app/src/**
links: []
supersedes: []
by:
  agent: a30
  task: sdk-049
  branch: main
created: 2027-01-01T04:47:24Z
---

Plain pane_read text shows the ❯ prompt (not >), ● for replies and tools, ⎿ for results, the spinner `· Verb… (1m 43s · ↓ 8k tokens)` while working, and `✻ Worked for 4s · done` at turn end. Most tool calls show as collapsed activity lines instead of ● Tool(target). screen.rs parses that layout. Fixtures are in bridge/tests/fixtures/screens/.
